// "오늘의 세계" 수집 (매일 수집 scripts/collect.ts 와 백필 scripts/world-backfill.ts 가 함께 쓴다).
//   1. 지정학 뉴스 검색 → 처음 보는 기사만 Claude 가 분류 (유형·지역·시장 영향 경로·중요도, 한국어 제목·요약)
//   2. 그날 기사 + 지표 스냅샷 + 지난 이슈 → Claude 가 핵심 이슈 정리 (같은 이야기는 같은 key 로 이어 붙임)
//   3. 며칠째·위험 온도·정렬은 코드가 정한다

import { askClaude } from "./claude";
import { COMPANIES, COMPANY_BY_ID } from "./companies";
import { getPool } from "./db";
import { MACRO_INDICATORS, formatMacroChange, formatMacroValue, type MacroValue } from "./macro";
import { fetchWorldNews, type RawArticle } from "./news";
import {
  REGION_LABEL,
  WORLD_IMPACTS,
  WORLD_REGIONS,
  WORLD_TYPES,
  sortIssues,
  worldRisk,
  type WorldImpact,
  type WorldIssue,
  type WorldSummary,
} from "./world";

export const WORLD_ID = "world";
const BATCH = 40; // 한 번에 분류할 기사 수 (claude CLI 시간 제한)

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

interface WorldItem {
  i: number;
  category: string; // WORLD_TYPES | irrelevant | duplicate
  importance: number;
  region: string;
  impacts: string[];
  title_ko: string;
  summary_ko: string;
}

const CLASSIFY_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          i: { type: "integer" },
          category: { type: "string", enum: [...WORLD_TYPES, "irrelevant", "duplicate"] },
          importance: { type: "integer", minimum: 1, maximum: 3 },
          region: { type: "string", enum: [...WORLD_REGIONS] },
          impacts: { type: "array", items: { type: "string", enum: [...WORLD_IMPACTS] } },
          title_ko: { type: "string" },
          summary_ko: { type: "string" },
        },
        required: ["i", "category", "importance", "region", "impacts", "title_ko", "summary_ko"],
      },
    },
  },
  required: ["items"],
};

const REGION_RULE = `지역(region): us 미국 · cn 중국(대만 포함) · kr 한국(남북 관계 포함) · jp 일본 · eu 유럽(영국 포함) · latam 남미·중남미 · global 그 밖(중동·러시아·우크라이나 등)
  - 사건의 주된 당사국으로 정한다. 미국이 관세·제재를 거는 쪽이면 us, 중국이 대응하는 쪽이 주된 뉴스면 cn
  - 중동·러시아 사건이라도 위 여섯 나라 정부의 결정이 핵심이면 그 나라로 (예: EU 의 대러 제재 → eu)`;

function classifyPrompt(articles: RawArticle[]): string {
  const list = articles.map((a, i) => ({ i, title: a.title, source: a.source, published: a.publishedAt.toISOString() }));
  return `당신은 개인 투자자를 위한 글로벌 정치·지정학 브리핑 에디터입니다.
아래는 각국 정치·외교·안보·무역 관련으로 검색된 최근 기사 헤드라인입니다. 영어 기사도 섞여 있습니다.

각 기사(i)를 분류하세요.
category(유형):
- conflict: 전쟁·군사 충돌·테러·안보 위협 (미사일, 공습, 휴전 포함)
- trade: 관세·제재·수출통제·무역협상
- politics: 선거·정권 교체·의회·탄핵·시위 등 국내 정치
- diplomacy: 정상회담·외교 협상·동맹
- policy: 정부의 산업·재정·규제 정책 (통화정책·금리는 제외)
- irrelevant: 정치·지정학과 무관(스포츠·연예·단순 기업 실적·주가 시황), 또는 금리·물가 같은 순수 경제지표 기사
- duplicate: 목록의 다른 기사와 같은 사건. 가장 정보가 많은 하나만 남기고 나머지는 duplicate
${REGION_RULE}
impacts(시장 영향 경로, 해당하는 것만 0~3개): oil 유가·에너지 · chips 반도체 공급망 · rates 금리·달러 · fx 환율 · defense 방산 · equities 증시 전반
importance: 1(참고) ~ 3(세계 시장에 영향을 줄 만한 핵심 사건)

작성 규칙:
- title_ko: 한국어로 간결하게 다시 쓴 제목 · summary_ko: 헤드라인에서 확인되는 사실만 한국어 1~2문장 (irrelevant/duplicate 는 둘 다 빈 문자열)
- 추측하지 말고, 모든 i 에 대해 정확히 하나씩 결과를 반환하세요.

기사 목록(JSON):
${JSON.stringify(list, null, 1)}`;
}

async function filterUnseen(fetched: RawArticle[]): Promise<RawArticle[]> {
  if (fetched.length === 0) return [];
  const { rows } = await getPool().query<{ url: string }>("SELECT url FROM articles WHERE company_id = $1 AND url = ANY($2)", [
    WORLD_ID,
    fetched.map((a) => a.url),
  ]);
  const seen = new Set(rows.map((r) => r.url));
  return fetched.filter((a) => !seen.has(a.url));
}

// 기사를 모아 분류·저장한다. dateFor: 기사마다 어느 날 브리핑에 넣을지.
// day: 그날만 검색 (백필). Google 의 날짜 검색은 앞뒤 날 기사도 섞여 오므로 keep 으로 그날 기사만 남긴다
// (남기지 않은 기사는 저장하지 않으니 그 날짜 차례에 다시 받는다).
export async function collectWorldArticles(
  since: Date,
  dateFor: (a: RawArticle) => string,
  day?: string,
  keep: (a: RawArticle) => boolean = () => true,
): Promise<number> {
  const fresh = await filterUnseen((await fetchWorldNews(since, day)).filter(keep));
  if (fresh.length === 0) {
    log(`[${WORLD_ID}] 새 기사 없음`);
    return 0;
  }
  log(`[${WORLD_ID}] 새 기사 ${fresh.length}건 분류 중 (${BATCH}건씩)`);
  const pool = getPool();
  let kept = 0;
  for (let start = 0; start < fresh.length; start += BATCH) {
    const batch = fresh.slice(start, start + BATCH);
    const { items } = await askClaude<{ items: WorldItem[] }>(classifyPrompt(batch), CLASSIFY_SCHEMA);
    const byIndex = new Map(items.map((it) => [it.i, it]));
    for (const [i, a] of batch.entries()) {
      const c = byIndex.get(i);
      if (!c) continue; // 빠뜨린 기사는 다음 실행에서 다시 분류
      const region = (WORLD_REGIONS as readonly string[]).includes(c.region) ? c.region : "global";
      const impacts = c.impacts.filter((x) => (WORLD_IMPACTS as readonly string[]).includes(x)).slice(0, 3);
      if (c.category !== "irrelevant" && c.category !== "duplicate") kept++;
      await pool.query(
        `INSERT INTO articles (url, company_id, title, source, lang, published_at, category, importance, title_ko, summary_ko, briefing_date, tags)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (url, company_id) DO NOTHING`,
        [a.url, WORLD_ID, a.title, a.source, a.lang, a.publishedAt, c.category, c.importance, c.title_ko || null, c.summary_ko || null, dateFor(a), { region, impacts }],
      );
    }
  }
  log(`[${WORLD_ID}] 저장 완료 (정리 대상 ${kept}건)`);
  return kept;
}

// 하루 정리 --------------------------------------------------------------------------

const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    issues: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: {
        type: "object",
        properties: {
          key: { type: "string" },
          title: { type: "string" },
          region: { type: "string", enum: [...WORLD_REGIONS] },
          type: { type: "string", enum: [...WORLD_TYPES] },
          severity: { type: "integer", minimum: 1, maximum: 3 },
          what: { type: "string" },
          why: { type: "string" },
          watch: { type: "string" },
          trend: { type: "string", enum: ["new", "escalating", "easing", "steady"] },
          impacts: { type: "array", items: { type: "string", enum: [...WORLD_IMPACTS] } },
          indicators: { type: "array", items: { type: "string" } },
          companies: { type: "array", items: { type: "string" } },
        },
        required: ["key", "title", "region", "type", "severity", "what", "why", "watch", "trend", "impacts", "indicators", "companies"],
      },
    },
  },
  required: ["issues"],
};

// date 이전의 가장 최근 정리 (이슈 이어 붙이기·며칠째 계산용)
async function previousWorld(date: string): Promise<{ date: string; world: WorldSummary }[]> {
  const { rows } = await getPool().query<{ date: string; world: WorldSummary }>(
    "SELECT date, world FROM briefings WHERE date < $1 AND world IS NOT NULL AND date >= ($1::date - 7) ORDER BY date DESC",
    [date],
  );
  return rows;
}

// 그날의 이슈 정리. 정리할 기사가 없으면 null (기존 값을 유지한다).
export async function buildWorldSummary(date: string, indicators: Record<string, MacroValue | null>): Promise<WorldSummary | null> {
  const pool = getPool();
  const { rows } = await pool.query<{ category: string; importance: number; title_ko: string; summary_ko: string; tags: { region: string; impacts: string[] } | null }>(
    `SELECT category, importance, title_ko, summary_ko, tags FROM articles
     WHERE briefing_date = $1 AND company_id = $2 AND category = ANY($3)
     ORDER BY importance DESC, published_at DESC LIMIT 80`,
    [date, WORLD_ID, [...WORLD_TYPES]],
  );
  if (rows.length === 0) return null;

  const prev = await previousWorld(date);
  // 최근 7일에 다룬 이슈 (같은 key 는 가장 최근 것만)
  const recent = new Map<string, { title: string; region: string; last_date: string; last_trend: string }>();
  for (const p of prev) for (const i of p.world.issues) if (!recent.has(i.key)) recent.set(i.key, { title: i.title, region: i.region, last_date: p.date, last_trend: i.trend });

  const snapshot = MACRO_INDICATORS.flatMap((ind) => {
    const v = indicators[ind.id];
    return v ? [{ id: ind.id, name: ind.name, value: formatMacroValue(ind, v), change: formatMacroChange(ind, v) }] : [];
  });
  const news = rows.map((r) => ({ type: r.category, region: r.tags?.region, impacts: r.tags?.impacts, importance: r.importance, title: r.title_ko, summary: r.summary_ko }));

  const out = await askClaude<{ issues: Omit<WorldIssue, "days" | "first_date">[] }>(
    `당신은 개인 투자자를 위한 글로벌 정치·지정학 브리핑 에디터입니다.
${date} 하루 동안 수집한 정치·지정학 뉴스와 그날 시장 지표를 바탕으로 "오늘의 세계" 핵심 이슈를 한국어로 정리하세요.

- issues: 같은 사건의 기사들은 하나로 묶어 3~10개. 미국·중국·한국·일본·유럽·남미 순으로 중요하며, 각 지역에 의미 있는 이슈가 있으면 빠뜨리지 마세요.
  그 밖의 큰 사건(중동·러시아 등)은 region global 로 넣습니다.
  - key: 아래 [최근 이슈]와 같은 이야기면 그 key 를 그대로, 새 이슈면 영어 소문자와 하이픈 3~5단어 (예: us-china-chip-controls)
  - title: 짧은 이슈 이름 · what: 무슨 일인지 1~2문장(사실만) · why: 왜 시장·투자자에게 중요한지 1~2문장
  - watch: 앞으로 지켜볼 일정·변수 한 문장 (뉴스에 근거가 없으면 빈 문자열)
  - trend: 새 이슈 new, [최근 이슈]와 비교해 격화 escalating / 완화 easing / 비슷 steady
  - severity: 1(참고) ~ 3(세계 시장에 영향을 줄 핵심)
  - impacts: 시장 영향 경로 0~3개 (oil·chips·rates·fx·defense·equities)
  - indicators: 이 이슈와 관련 있어 보이는 [지표]의 id 0~3개 (목록의 id 만). companies: 영향이 큰 [관심 기업] id 0~4개 (목록의 id 만)
- why 에서 지표를 언급할 때는 [지표]에 주어진 값만 쓰고, 인과를 단정하지 말고 "관련 있어 보인다" 수준으로 쓰세요.
- 주어진 뉴스에 없는 사실, 가격 예측, 매수·매도 권유는 쓰지 마세요.
${REGION_RULE}

[최근 이슈] key · 이름 · 지역 · 마지막으로 다룬 날 · 그때 추세
${[...recent].map(([k, v]) => `${k} · ${v.title} · ${REGION_LABEL[v.region as keyof typeof REGION_LABEL] ?? v.region} · ${v.last_date} · ${v.last_trend}`).join("\n") || "(없음)"}

[지표] (JSON, 그날 기준)
${JSON.stringify(snapshot)}

[관심 기업] id=이름
${COMPANIES.map((c) => `${c.id}=${c.nameKo}`).join(", ")}

[뉴스] (JSON)
${JSON.stringify(news, null, 1)}`,
    SUMMARY_SCHEMA,
  );

  const indicatorIds = new Set(MACRO_INDICATORS.map((i) => i.id));
  const yesterday = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const issues: WorldIssue[] = out.issues.map((i) => {
    const key = i.key.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 60) || "issue";
    // Claude 에게 보여 준 것과 같은 범위(최근 7일)에서 같은 key 가 마지막으로 나온 정리
    const seen = prev.find((p) => p.world.issues.some((x) => x.key === key));
    const before = seen?.world.issues.find((x) => x.key === key);
    // 바로 전날 정리에 있었을 때만 '며칠째'를 이어 센다 (중간이 비면 1로, 첫 등장일은 유지)
    const consecutive = seen?.date === yesterday;
    return {
      ...i,
      key,
      severity: Math.min(3, Math.max(1, i.severity)) as 1 | 2 | 3,
      impacts: i.impacts.filter((x): x is WorldImpact => (WORLD_IMPACTS as readonly string[]).includes(x)).slice(0, 3),
      indicators: i.indicators.filter((id) => indicatorIds.has(id)).slice(0, 3),
      companies: i.companies.filter((id) => COMPANY_BY_ID.has(id)).slice(0, 4),
      days: before && consecutive ? before.days + 1 : 1,
      first_date: before ? before.first_date : date,
      trend: before ? (i.trend === "new" ? "steady" : i.trend) : "new",
    };
  });
  // 같은 날 같은 key 가 둘이면 첫 번째만
  const unique = issues.filter((i, n) => issues.findIndex((x) => x.key === i.key) === n);
  return { ...worldRisk(unique), issues: sortIssues(unique) };
}
