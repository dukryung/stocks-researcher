// Daily 투자 일기: 저장·조회, "정리하기" AI 분석, 시황 비교.
// 숫자(지표 변화, 주가 흐름, 일치 판정)는 코드가 계산하고 Claude 는 일기를 정리·해석만 한다.

import { createHash } from "node:crypto";
import { askClaude } from "./claude";
import { COMPANIES, COMPANY_BY_ID } from "./companies";
import { getPool } from "./db";
import { MACRO_INDICATORS, MACRO_MOOD_LABEL, formatMacroChange, formatMacroValue, type MacroMood, type MacroSummary } from "./macro";
import type { PricePoint } from "./quotes";
import { REGION_LABEL, RISK_LABEL, sortIssues, type WorldSummary } from "./world";

export type Stance = MacroMood; // risk_on(낙관) | neutral | risk_off(비관) — 시황 분위기와 같은 척도

export const STANCE_LABEL: Record<Stance, string> = { risk_on: "낙관", neutral: "중립", risk_off: "비관" };

export interface FlowNode {
  id: string;
  label: string;
  kind: "cause" | "effect" | "action" | "risk";
}

export interface Claim {
  text: string;
  subject_type: "company" | "indicator" | "market" | "other";
  subject: string; // company id, indicator id, "market", 또는 자유 이름
  direction: "up" | "down" | "flat";
}

export interface JournalAnalysis {
  summary: string;
  stance: Stance;
  stance_reason: string;
  flow: { nodes: FlowNode[]; edges: { from: string; to: string }[] };
  claims: Claim[];
  // title: 정리할 때의 원칙 제목. 원칙 순서를 나중에 바꿔도 지난 일기가 다른 원칙을 가리키지 않게 함께 저장한다.
  principles: { principle: number; title?: string; aligned: boolean; note: string }[];
  checkpoints: string[];
  companies: string[];
  context_date: string | null; // 비교에 쓴 브리핑 날짜
}

export interface JournalEntry {
  date: string;
  body: string;
  updated_at: Date;
}

export interface AnalysisRow {
  date: string;
  status: "pending" | "done" | "error";
  body_hash: string;
  result: JournalAnalysis | null;
  error: string | null;
  requested_at: Date;
  finished_at: Date | null;
}

export const hashBody = (body: string) => createHash("sha1").update(body.trim()).digest("hex");

// 정리는 보통 1분 안에 끝난다. 정리 도중 웹서버가 재시작되면(배포·재부팅) 'pending' 이 영구히 남으므로,
// 이보다 오래된 pending 은 시간 초과 오류로 보고 다시 정리할 수 있게 한다 (markPending 의 중복 방지 기준과 같다).
const PENDING_TIMEOUT_MS = 10 * 60_000;
const TIMEOUT_MESSAGE = "정리가 시간 안에 끝나지 않았습니다";

function expirePending<T extends { status: AnalysisRow["status"] | null; requested_at: Date | null; error?: string | null }>(row: T): T {
  if (row.status === "pending" && row.requested_at && Date.now() - row.requested_at.getTime() > PENDING_TIMEOUT_MS) {
    return { ...row, status: "error", error: TIMEOUT_MESSAGE };
  }
  return row;
}

export const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime());

// 조회 ---------------------------------------------------------------------------

export async function getEntry(date: string): Promise<{ entry: JournalEntry | null; analysis: AnalysisRow | null }> {
  const pool = getPool();
  const [e, a] = await Promise.all([
    pool.query<JournalEntry>("SELECT date, body, updated_at FROM journal_entries WHERE date = $1", [date]),
    pool.query<AnalysisRow>(
      "SELECT date, status, body_hash, result, error, requested_at, finished_at FROM journal_analyses WHERE date = $1",
      [date],
    ),
  ]);
  return { entry: e.rows[0] ?? null, analysis: a.rows[0] ? expirePending(a.rows[0]) : null };
}

export interface EntrySummary {
  date: string;
  body: string;
  stance: Stance | null;
  summary: string | null;
  status: AnalysisRow["status"] | null;
  stale: boolean;
  mood: MacroMood | null; // 그날 시황 분위기
}

export async function listEntries(limit = 120): Promise<EntrySummary[]> {
  const { rows } = await getPool().query<{
    date: string;
    body: string;
    status: AnalysisRow["status"] | null;
    requested_at: Date | null;
    body_hash: string | null;
    result: JournalAnalysis | null;
    mood: MacroMood | null;
  }>(
    `SELECT e.date, e.body, a.status, a.requested_at, a.body_hash, a.result,
            (SELECT b.macro->>'mood' FROM briefings b WHERE b.date <= e.date AND b.macro IS NOT NULL ORDER BY b.date DESC LIMIT 1) AS mood
     FROM journal_entries e LEFT JOIN journal_analyses a ON a.date = e.date
     ORDER BY e.date DESC LIMIT $1`,
    [limit],
  );
  return rows.map(expirePending).map((r) => ({
    date: r.date,
    body: r.body,
    status: r.status,
    stance: r.status === "done" ? (r.result?.stance ?? null) : null,
    summary: r.status === "done" ? (r.result?.summary ?? null) : null,
    stale: !!r.body_hash && r.body_hash !== hashBody(r.body),
    mood: r.mood,
  }));
}

// 그 날짜 이전(포함) 가장 최근 브리핑: 일기와 비교할 시황
export async function marketContext(date: string) {
  const { rows } = await getPool().query<{
    date: string;
    headline_ko: string;
    macro: MacroSummary | null;
    company_summaries: Record<string, string>;
    world: WorldSummary | null;
  }>(
    "SELECT date, headline_ko, macro, company_summaries, world FROM briefings WHERE date <= $1 ORDER BY date DESC LIMIT 1",
    [date],
  );
  return rows[0] ?? null;
}

// 저장 ---------------------------------------------------------------------------

export async function saveEntry(date: string, body: string) {
  await getPool().query(
    `INSERT INTO journal_entries (date, body) VALUES ($1, $2)
     ON CONFLICT (date) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`,
    [date, body],
  );
}

// 분석 요청을 pending 으로 기록한다. 같은 본문을 이미 정리 중이면 false (중복 실행 방지).
export async function markPending(date: string, body: string): Promise<boolean> {
  const hash = hashBody(body);
  const { rowCount } = await getPool().query(
    `INSERT INTO journal_analyses (date, status, body_hash, requested_at) VALUES ($1, 'pending', $2, now())
     ON CONFLICT (date) DO UPDATE SET status = 'pending', body_hash = $2, error = NULL, requested_at = now(), finished_at = NULL
     WHERE NOT (journal_analyses.status = 'pending' AND journal_analyses.body_hash = $2
                AND journal_analyses.requested_at > now() - interval '10 minutes')`,
    [date, hash],
  );
  return (rowCount ?? 0) > 0;
}

// AI 정리 -------------------------------------------------------------------------

const ANALYSIS_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    stance: { type: "string", enum: ["risk_on", "neutral", "risk_off"] },
    stance_reason: { type: "string" },
    flow: {
      type: "object",
      properties: {
        nodes: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              kind: { type: "string", enum: ["cause", "effect", "action", "risk"] },
            },
            required: ["id", "label", "kind"],
          },
        },
        edges: {
          type: "array",
          items: {
            type: "object",
            properties: { from: { type: "string" }, to: { type: "string" } },
            required: ["from", "to"],
          },
        },
      },
      required: ["nodes", "edges"],
    },
    claims: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          subject_type: { type: "string", enum: ["company", "indicator", "market", "other"] },
          subject: { type: "string" },
          direction: { type: "string", enum: ["up", "down", "flat"] },
        },
        required: ["text", "subject_type", "subject", "direction"],
      },
    },
    principles: {
      type: "array",
      items: {
        type: "object",
        properties: {
          principle: { type: "integer" },
          aligned: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["principle", "aligned", "note"],
      },
    },
    checkpoints: { type: "array", maxItems: 4, items: { type: "string" } },
    companies: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "stance", "stance_reason", "flow", "claims", "principles", "checkpoints", "companies"],
};

function analysisPrompt(
  date: string,
  body: string,
  principles: { title: string; body: string }[],
  ctx: Awaited<ReturnType<typeof marketContext>>,
): string {
  const indicators = ctx?.macro
    ? MACRO_INDICATORS.flatMap((ind) => {
        const v = ctx.macro!.indicators[ind.id];
        return v ? [`${ind.id} (${ind.name}): ${formatMacroValue(ind, v)} ${formatMacroChange(ind, v)}`] : [];
      })
    : [];
  return `당신은 개인 투자자의 투자 일기를 정리해 주는 조수입니다. 판단을 대신하거나 매수·매도를 권하지 말고,
사용자가 쓴 생각을 구조화하고 사실만 짚으세요. 모든 출력은 한국어입니다.

[일기 날짜] ${date}

[일기 본문]
${body}

[사용자의 투자 원칙] (번호는 화면에 보이는 순서)
${principles.map((p, i) => `${i + 1}. ${p.title}${p.body ? ` — ${p.body.replace(/\n/g, " / ")}` : ""}`).join("\n") || "(없음)"}

[그날 시황] (브리핑 ${ctx?.date ?? "없음"})
- 시장 분위기: ${ctx?.macro ? `${MACRO_MOOD_LABEL[ctx.macro.mood]} — ${ctx.macro.mood_reason}` : "정보 없음"}
- 오늘의 핵심: ${ctx?.headline_ko?.replace(/\n/g, " / ") ?? "정보 없음"}
- 지표: ${indicators.join("; ") || "정보 없음"}
- 그날 정치·지정학: ${ctx?.world ? `위험 ${RISK_LABEL[ctx.world.risk]} — ${sortIssues(ctx.world.issues).slice(0, 6).map((i) => `[${REGION_LABEL[i.region]}] ${i.title}`).join(" / ")}` : "정보 없음"}

[종목 id 목록] ${COMPANIES.map((c) => `${c.id}=${c.nameKo}(${c.ticker})`).join(", ")}
[지표 id 목록] ${MACRO_INDICATORS.map((i) => `${i.id}=${i.name}`).join(", ")}

작성할 것:
- summary: 일기의 핵심 생각 한두 문장.
- stance: 일기에 드러난 시장 전체 전망. risk_on(낙관) / neutral(중립) / risk_off(비관). 드러나지 않으면 neutral.
- stance_reason: 그렇게 본 근거가 되는 일기 속 표현 한 문장.
- flow: 생각의 흐름. 원인(cause)→결과(effect)→행동(action), 걱정거리는 risk. 노드 3~8개, label 은 12자 안팎의 짧은 명사구,
  id 는 n1, n2… edges 는 이어지는 방향(from→to). 일기에 없는 연결은 만들지 마세요.
- claims: 일기 속 검증할 수 있는 방향성 주장 0~6개. subject_type 이 company 면 subject 는 종목 id 목록의 id,
  indicator 면 지표 id 목록의 id, 시장 전체면 market, 목록에 없으면 other 와 그 이름. direction 은 up / down / flat.
- principles: 일기의 계획·행동과 관련 있는 원칙만. principle 은 번호, aligned 는 원칙과 맞는지,
  note 는 사실만 한 문장 (예: "원칙 2의 '20일선 20% 매수'와 같은 계획입니다", "원칙 2는 고점 대비 −8%에서 전량 매도인데, 보유 유지 계획입니다").
  권유나 훈계는 쓰지 마세요.
- checkpoints: 나중에 확인할 구체적인 것 0~4개 (가격 수준, 발표 일정 등 일기와 시황에 근거한 것만).
- companies: 일기에서 언급한 종목의 id (목록에 있는 것만).`;
}

// "정리하기": pending 으로 기록된 뒤 백그라운드(after)에서 실행된다.
// hash = 정리를 요청한 본문. 그 사이 일기가 바뀌었으면 정리하지 않고, 결과도 그 hash 의 요청에만 저장한다
// (두 탭에서 요청해 앞선 실행 결과가 뒤 요청의 최신 정리처럼 저장되지 않게).
export async function runAnalysis(date: string, hash: string) {
  const pool = getPool();
  try {
    const { entry } = await getEntry(date);
    if (!entry) throw new Error("일기가 없습니다");
    if (hashBody(entry.body) !== hash) throw new Error("정리를 요청한 뒤 일기가 바뀌었습니다. 다시 정리하기를 눌러 주세요");
    const [principles, ctx] = await Promise.all([
      pool.query<{ title: string; body: string }>("SELECT title, body FROM principles ORDER BY position, id"),
      marketContext(date),
    ]);
    const out = await askClaude<Omit<JournalAnalysis, "context_date">>(
      analysisPrompt(date, entry.body, principles.rows, ctx),
      ANALYSIS_SCHEMA,
    );
    const known = new Set(COMPANIES.map((c) => c.id));
    const result: JournalAnalysis = {
      ...out,
      companies: out.companies.filter((id) => known.has(id)),
      // 번호에 맞는 원칙 제목을 함께 저장하고, 범위 밖 번호는 버린다
      principles: out.principles.flatMap((p) => {
        const title = principles.rows[p.principle - 1]?.title;
        return title ? [{ ...p, title }] : [];
      }),
      context_date: ctx?.date ?? null,
    };
    await pool.query(
      "UPDATE journal_analyses SET status = 'done', result = $3, error = NULL, finished_at = now() WHERE date = $1 AND body_hash = $2",
      [date, hash, result],
    );
  } catch (e) {
    console.error(`[journal] ${date} 정리 실패:`, e);
    await pool.query(
      "UPDATE journal_analyses SET status = 'error', error = $3, finished_at = now() WHERE date = $1 AND body_hash = $2",
      [date, hash, e instanceof Error ? e.message.slice(0, 300) : String(e)],
    );
  }
}

// 나 vs 시장 ------------------------------------------------------------------------

export type Verdict = "same" | "opposite" | "mixed" | "none";

export interface ComparisonRow {
  claim: string;
  data: string; // 비교에 쓴 시황 데이터 설명
  verdict: Verdict;
}

const moodScore: Record<MacroMood, number> = { risk_on: 1, neutral: 0, risk_off: -1 };
const dirScore = { up: 1, flat: 0, down: -1 } as const;

function verdictOf(claim: number, market: number): Verdict {
  if (claim === 0 || market === 0) return claim === market ? "same" : "mixed";
  return claim === market ? "same" : "opposite";
}

// 전망 vs 시황 분위기
export function compareStance(stance: Stance, mood: MacroMood | null | undefined): Verdict {
  return mood ? verdictOf(moodScore[stance], moodScore[mood]) : "none";
}

// 주장 하나하나를 그날 시황 데이터와 대조한다. 주장은 예측이므로 '최근 시장 흐름과 같은 방향인가' 로 본다.
//   indicator → 그날 지표 변화, company → 일기 날짜까지 20거래일 주가 흐름, market → 그날 시황 분위기
export function compareClaims(
  claims: Claim[],
  macro: MacroSummary | null | undefined,
  histories: Record<string, PricePoint[]>,
  date: string,
): ComparisonRow[] {
  return claims.map((c) => {
    const want = dirScore[c.direction];
    if (c.subject_type === "indicator") {
      const ind = MACRO_INDICATORS.find((i) => i.id === c.subject);
      const v = ind && macro?.indicators[ind.id];
      if (!ind || !v) return { claim: c.text, data: "비교할 지표 데이터 없음", verdict: "none" };
      return {
        claim: c.text,
        data: `${ind.name} ${formatMacroValue(ind, v)} ${formatMacroChange(ind, v)} (브리핑 기준)`,
        verdict: verdictOf(want, Math.sign(v.change)),
      };
    }
    if (c.subject_type === "company") {
      const company = COMPANY_BY_ID.get(c.subject);
      const h = (histories[c.subject] ?? []).filter((p) => p.date <= date);
      if (!company || h.length < 21) return { claim: c.text, data: "비교할 주가 데이터 없음", verdict: "none" };
      const last = h[h.length - 1];
      const base = h[h.length - 21];
      const pct = (last.close / base.close - 1) * 100;
      const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "–";
      return {
        claim: c.text,
        data: `${company.nameKo} 최근 20거래일 ${arrow} ${Math.abs(pct).toFixed(1)}%`,
        verdict: verdictOf(want, Math.sign(pct)),
      };
    }
    if (c.subject_type === "market") {
      if (!macro) return { claim: c.text, data: "그날 시황 분위기 정보 없음", verdict: "none" };
      return {
        claim: c.text,
        data: `시장 분위기 ${MACRO_MOOD_LABEL[macro.mood]}`,
        verdict: verdictOf(want, moodScore[macro.mood]),
      };
    }
    return { claim: c.text, data: "비교할 데이터 없음", verdict: "none" };
  });
}
