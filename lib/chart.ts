// 트레이딩뷰식 차트: 그림·설정 저장, 명령창 AI 작도.
// AI 는 "12/14 고가에서 -10%" 처럼 가격의 기준만 고르고, 실제 숫자는 resolvePrice 가 캔들에서 계산한다.

import { askClaude } from "./claude";
import type { Company } from "./companies";
import {
  CHART_CONFIG,
  DEFAULT_STEPS,
  bollinger,
  DRAWING_COLORS,
  KIND_LABEL,
  type ChartPoint,
  type ChartSettings,
  type Drawing,
  type DrawingColor,
  type DrawingData,
} from "./chart-shared";
import { getPool } from "./db";
import { fetchCandles, type Candle } from "./quotes";

// 저장 ----------------------------------------------------------------------------

interface DrawingRow {
  id: string; // BIGSERIAL 은 문자열로 온다
  kind: string;
  data: DrawingData;
  label: string | null;
  color: DrawingColor;
  source: "user" | "ai";
  prompt: string | null;
}

// 검색으로 열었던 종목(네이버 코드로 저장)을 나중에 관심 기업에 추가하면, 그 코드로 쌓인 그림·설정을 기업 id 로 옮긴다.
// 관심 기업 차트를 열 때마다 부르며, 옮길 것이 없으면 아무것도 바꾸지 않는다. 설정은 기업 id 쪽이 이미 있으면 그대로 둔다.
export async function adoptCodeData(company: Company) {
  const code = company.quote.code;
  if (code === company.id) return;
  const pool = getPool();
  await pool.query("UPDATE chart_drawings SET company_id = $1 WHERE company_id = $2", [company.id, code]);
  await pool.query(
    "UPDATE chart_settings SET company_id = $1 WHERE company_id = $2 AND NOT EXISTS (SELECT 1 FROM chart_settings WHERE company_id = $1)",
    [company.id, code],
  );
}

export async function listDrawings(companyId: string): Promise<Drawing[]> {
  const { rows } = await getPool().query<DrawingRow>(
    "SELECT id, kind, data, label, color, source, prompt FROM chart_drawings WHERE company_id = $1 ORDER BY id",
    [companyId],
  );
  return rows.map((r) => ({ id: Number(r.id), data: r.data, label: r.label, color: r.color, source: r.source, prompt: r.prompt }));
}

// 직접 끌어서 고친 그림 저장 (종류는 그대로). 사용자가 손본 그림은 사용자 그림이 되어, AI 의 'AI 그림 지우기' 대상에서 빠진다.
export async function updateDrawingData(companyId: string, id: number, data: DrawingData): Promise<boolean> {
  const r = await getPool().query("UPDATE chart_drawings SET data = $3, source = 'user' WHERE company_id = $1 AND id = $2 AND kind = $4", [
    companyId,
    id,
    data,
    data.kind,
  ]);
  return (r.rowCount ?? 0) > 0;
}

export async function insertDrawing(
  companyId: string,
  d: { data: DrawingData; label?: string | null; color?: DrawingColor; source?: "user" | "ai"; prompt?: string | null },
) {
  await getPool().query(
    "INSERT INTO chart_drawings (company_id, kind, data, label, color, source, prompt) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [companyId, d.data.kind, d.data, d.label ?? null, d.color ?? "accent", d.source ?? "user", d.prompt ?? null],
  );
}

// aiOnly: AI 명령에서 부를 때. 사용자가 직접 그린 그림은 지우지 않는다 (화면에서 직접만 지울 수 있다).
// 지운 개수를 돌려준다.
export async function deleteDrawings(companyId: string, target: { id: number } | { scope: "ai" | "all" }, aiOnly = false): Promise<number> {
  const pool = getPool();
  const onlyAi = aiOnly || ("scope" in target && target.scope === "ai") ? " AND source = 'ai'" : "";
  const r =
    "id" in target
      ? await pool.query(`DELETE FROM chart_drawings WHERE company_id = $1 AND id = $2${onlyAi}`, [companyId, target.id])
      : await pool.query(`DELETE FROM chart_drawings WHERE company_id = $1${onlyAi}`, [companyId]);
  return r.rowCount ?? 0;
}

export async function getSettings(companyId: string): Promise<ChartSettings> {
  const { rows } = await getPool().query<{ peak: number | null; steps: number[] }>(
    "SELECT peak, steps FROM chart_settings WHERE company_id = $1",
    [companyId],
  );
  return rows[0] ? { peak: rows[0].peak, steps: rows[0].steps } : { peak: null, steps: DEFAULT_STEPS };
}

export async function saveSettings(companyId: string, s: ChartSettings) {
  await getPool().query(
    `INSERT INTO chart_settings (company_id, peak, steps) VALUES ($1, $2, $3)
     ON CONFLICT (company_id) DO UPDATE SET peak = EXCLUDED.peak, steps = EXCLUDED.steps, updated_at = now()`,
    [companyId, s.peak, JSON.stringify(s.steps)],
  );
}

// 일기 본문에서 종목을 찾는 정규식 (PostgreSQL). \m \M 은 로캘에 따라 한글을 단어 문자로 봐서 쓰지 않는다.
// - 한글 이름: 앞은 한글이 아니고, 뒤는 끝·한글 아님·조사만 ("메타의" O, "메타버스" X, "인텔리전스" X)
// - 영문 이름: 대소문자 무시, 앞뒤가 영문·숫자가 아닐 때만 ("Meta" O, "metadata" X). 뉴스 검색어의 OR 는 나눠서
// - 티커: 대문자 그대로, 앞뒤가 영문·숫자가 아닐 때만 ("ANT는" O, "Palantir" X)
const PARTICLES = "은는이가을를의도와과에로만";
export function journalPatterns(company: Company, aliases: string[] = []) {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ko = [company.nameKo.replace(/\s*\(.*\)/, "")].filter(Boolean).map(esc);
  const en = [...company.newsEn.replace(/[()"]/g, "").split(/\s+OR\s+/), ...aliases].map((s) => s.trim()).filter(Boolean).map(esc);
  return {
    ko: `(^|[^가-힣])(${ko.join("|")})($|[^가-힣]|[${PARTICLES}])`,
    // 검색으로 연 종목처럼 영문 이름이 없으면 아무것도 맞지 않는 패턴
    en: en.length ? `(^|[^A-Za-z0-9])(${en.join("|")})($|[^A-Za-z0-9])` : "[^\\s\\S]",
    // 한 글자 티커(F, T 등)는 일기 속 단독 대문자와 헷갈리므로 찾지 않는다
    ticker: company.ticker.length > 1 ? `(^|[^A-Za-z0-9])${esc(company.ticker)}($|[^A-Za-z0-9])` : "[^\\s\\S]",
  };
}

// 투자 일기에서 이 종목을 다룬 날: AI 정리가 언급 종목으로 뽑았거나 본문에 이름·티커가 나온 날.
export async function journalMarks(company: Company): Promise<{ date: string; summary: string | null }[]> {
  const p = journalPatterns(company, CHART_CONFIG[company.id]?.aliases);
  const { rows } = await getPool().query<{ date: string; summary: string | null }>(
    `SELECT e.date, CASE WHEN a.status = 'done' THEN a.result->>'summary' END AS summary
     FROM journal_entries e LEFT JOIN journal_analyses a ON a.date = e.date
     WHERE (a.status = 'done' AND a.result->'companies' ? $1) OR e.body ~ $2 OR e.body ~* $3 OR e.body ~ $4
     ORDER BY e.date`,
    [company.id, p.ko, p.en, p.ticker],
  );
  return rows;
}

// 사용자 입력 검증 (직접 그리기). 형식이 맞지 않으면 null.
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e9;
const isPoint = (v: unknown): v is ChartPoint =>
  !!v && typeof v === "object" && isDate((v as { date: unknown }).date) && isPrice((v as { price: unknown }).price);

export function validDrawing(d: unknown): DrawingData | null {
  if (!d || typeof d !== "object") return null;
  const x = d as Record<string, unknown>;
  switch (x.kind) {
    case "hline":
      return isPrice(x.price) ? { kind: "hline", price: x.price } : null;
    case "trend":
      if (!isPoint(x.a) || !isPoint(x.b)) return null;
      {
        const [a, b] = x.a.date <= x.b.date ? [x.a, x.b] : [x.b, x.a];
        return { kind: "trend", a: { date: a.date, price: a.price }, b: { date: b.date, price: b.price }, extend: !!x.extend };
      }
    case "zone":
      return isPrice(x.top) && isPrice(x.bottom) && isDate(x.from) && isDate(x.to)
        ? {
            kind: "zone",
            top: Math.max(x.top, x.bottom),
            bottom: Math.min(x.top, x.bottom),
            from: x.from < x.to ? x.from : x.to,
            to: x.from < x.to ? x.to : x.from,
          }
        : null;
    case "text":
      return isDate(x.date) && isPrice(x.price) && typeof x.text === "string" && x.text.trim()
        ? { kind: "text", date: x.date, price: x.price, text: x.text.trim().slice(0, 60) }
        : null;
    default:
      return null;
  }
}

// AI 작도 --------------------------------------------------------------------------

// 가격 기준. value 는 사용자가 명령에 숫자를 직접 말했을 때만 쓴다.
interface PriceRef {
  base: "value" | "open" | "high" | "low" | "close" | "max_high" | "min_low" | "peak" | "ipo" | "last" | "bb_upper" | "bb_middle" | "bb_lower";
  value?: number;
  date?: string;
  from?: string;
  to?: string;
  pct?: number; // 기준 대비 % (예: -10)
}

interface AiPoint {
  date: string;
  price: PriceRef;
}

interface AiAction {
  op: "add" | "delete" | "clear" | "set_peak";
  kind?: "hline" | "trend" | "zone" | "text";
  label?: string;
  color?: DrawingColor;
  price?: PriceRef;
  a?: AiPoint;
  b?: AiPoint;
  extend?: boolean;
  top?: PriceRef;
  bottom?: PriceRef;
  from?: string;
  to?: string;
  date?: string;
  text?: string;
  id?: number;
  scope?: "ai" | "all";
  steps?: number[];
}

const PRICE_REF_SCHEMA = {
  type: "object",
  properties: {
    base: {
      type: "string",
      enum: ["value", "open", "high", "low", "close", "max_high", "min_low", "peak", "ipo", "last", "bb_upper", "bb_middle", "bb_lower"],
    },
    value: { type: "number" },
    date: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    pct: { type: "number" },
  },
  required: ["base"],
};
const POINT_SCHEMA = { type: "object", properties: { date: { type: "string" }, price: PRICE_REF_SCHEMA }, required: ["date", "price"] };

const COMMAND_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    actions: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["add", "delete", "clear", "set_peak"] },
          kind: { type: "string", enum: ["hline", "trend", "zone", "text"] },
          label: { type: "string" },
          color: { type: "string", enum: DRAWING_COLORS },
          price: PRICE_REF_SCHEMA,
          a: POINT_SCHEMA,
          b: POINT_SCHEMA,
          extend: { type: "boolean" },
          top: PRICE_REF_SCHEMA,
          bottom: PRICE_REF_SCHEMA,
          from: { type: "string" },
          to: { type: "string" },
          date: { type: "string" },
          text: { type: "string" },
          id: { type: "integer" },
          scope: { type: "string", enum: ["ai", "all"] },
          steps: { type: "array", items: { type: "number" } },
        },
        required: ["op"],
      },
    },
  },
  required: ["reply", "actions"],
};

interface Ctx {
  candles: Candle[];
  peak: number | null;
  ipo: number | undefined;
  commandNumbers: number[]; // 명령에 사용자가 직접 쓴 숫자 (base: value 는 이 안의 숫자만 허용)
  bbPeriod: number; // 화면에서 고른 볼린저 밴드 기간
}

// 그 날짜 이하의 마지막 봉 (휴장일이면 직전 거래일)
function candleOn(candles: Candle[], date: string | undefined): Candle | null {
  if (!date) return null;
  let found: Candle | null = null;
  for (const c of candles) {
    if (c.date <= date) found = c;
    else break;
  }
  return found;
}

function resolvePrice(ref: PriceRef | undefined, ctx: Ctx, pointDate?: string): number {
  if (!ref) throw new Error("가격 기준이 없습니다");
  let p: number | undefined;
  switch (ref.base) {
    case "value":
      if (ref.value === undefined || !ctx.commandNumbers.some((n) => Math.abs(n - ref.value!) < 1e-9)) {
        throw new Error("명령에 없는 가격 숫자는 쓸 수 없습니다");
      }
      p = ref.value;
      break;
    case "open":
    case "high":
    case "low":
    case "close": {
      const c = candleOn(ctx.candles, ref.date ?? pointDate);
      if (!c) throw new Error(`${ref.date ?? pointDate ?? "날짜 없음"} 의 봉이 없습니다`);
      p = c[ref.base];
      break;
    }
    case "max_high":
    case "min_low": {
      const inRange = ctx.candles.filter((c) => (!ref.from || c.date >= ref.from) && (!ref.to || c.date <= ref.to));
      if (inRange.length === 0) throw new Error("기간 안에 봉이 없습니다");
      p = ref.base === "max_high" ? Math.max(...inRange.map((c) => c.high)) : Math.min(...inRange.map((c) => c.low));
      break;
    }
    case "peak":
      if (!ctx.peak) throw new Error("입력된 고점이 없습니다");
      p = ctx.peak;
      break;
    case "ipo":
      p = ctx.ipo;
      break;
    case "last":
      p = ctx.candles.at(-1)?.close;
      break;
    case "bb_upper":
    case "bb_middle":
    case "bb_lower": {
      // 그 날(없으면 마지막 봉)의 볼린저 밴드 값
      const c = candleOn(ctx.candles, ref.date ?? pointDate ?? ctx.candles.at(-1)?.date);
      const b = c ? bollinger(ctx.candles.map((x) => x.close), ctx.bbPeriod)[ctx.candles.indexOf(c)] : null;
      if (!b) throw new Error(`${ctx.bbPeriod}일 볼린저 밴드는 봉 ${ctx.bbPeriod}개부터 계산됩니다 (지금 ${ctx.candles.length}개)`);
      p = b[ref.base.slice(3) as "upper" | "middle" | "lower"];
      break;
    }
  }
  if (p === undefined || !Number.isFinite(p)) throw new Error(`가격을 정할 수 없습니다 (${ref.base})`);
  const out = p * (1 + (ref.pct ?? 0) / 100);
  if (!(out > 0)) throw new Error("가격이 0 이하입니다");
  return Math.round(out * 100) / 100;
}

// 날짜 기준으로 쓰는 날짜: max_high·min_low 는 그 값이 나온 날로 맞춘다 (추세선 꼭짓점이 실제 고점·저점에 붙게)
function resolveDate(pt: AiPoint, ctx: Ctx): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pt.date)) throw new Error(`날짜 형식 오류: ${pt.date}`);
  const r = pt.price;
  if (r.base === "max_high" || r.base === "min_low") {
    const inRange = ctx.candles.filter((c) => (!r.from || c.date >= r.from) && (!r.to || c.date <= r.to));
    const pick = inRange.reduce<Candle | null>(
      (best, c) => (!best ? c : r.base === "max_high" ? (c.high > best.high ? c : best) : c.low < best.low ? c : best),
      null,
    );
    if (pick) return pick.date;
  }
  return candleOn(ctx.candles, pt.date)?.date ?? pt.date;
}

function toDrawing(a: AiAction, ctx: Ctx): DrawingData {
  const first = ctx.candles[0]?.date ?? "";
  const last = ctx.candles.at(-1)?.date ?? "";
  switch (a.kind) {
    case "hline":
      return { kind: "hline", price: resolvePrice(a.price, ctx) };
    case "trend": {
      if (!a.a || !a.b) throw new Error("추세선 두 점이 없습니다");
      const pa = { date: resolveDate(a.a, ctx), price: 0 };
      const pb = { date: resolveDate(a.b, ctx), price: 0 };
      pa.price = resolvePrice(a.a.price, ctx, pa.date);
      pb.price = resolvePrice(a.b.price, ctx, pb.date);
      return pa.date <= pb.date ? { kind: "trend", a: pa, b: pb, extend: a.extend ?? false } : { kind: "trend", a: pb, b: pa, extend: a.extend ?? false };
    }
    case "zone": {
      const t = resolvePrice(a.top, ctx);
      const b = resolvePrice(a.bottom, ctx);
      const from = a.from && /^\d{4}-\d{2}-\d{2}$/.test(a.from) ? a.from : first;
      const to = a.to && /^\d{4}-\d{2}-\d{2}$/.test(a.to) ? a.to : last;
      return { kind: "zone", top: Math.max(t, b), bottom: Math.min(t, b), from: from < to ? from : to, to: from < to ? to : from };
    }
    case "text": {
      const date = a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? (candleOn(ctx.candles, a.date)?.date ?? a.date) : last;
      if (!a.text?.trim()) throw new Error("텍스트가 비었습니다");
      return { kind: "text", date, price: resolvePrice(a.price, ctx, date), text: a.text.trim().slice(0, 60) };
    }
    default:
      throw new Error("그림 종류가 없습니다");
  }
}

function commandPrompt(
  company: Company,
  command: string,
  candles: Candle[],
  settings: ChartSettings,
  drawings: Drawing[],
  principles: { title: string; body: string }[],
  bbPeriod: number,
): string {
  const ipo = CHART_CONFIG[company.id]?.ipoPrice;
  const rows = candles.slice(-150).map((c) => `${c.date} ${c.open} ${c.high} ${c.low} ${c.close} ${c.volume}`);
  return `너는 주식 차트 작도 도우미다. 사용자의 명령대로 ${company.nameKo}(${company.ticker}) 일봉 차트에 그림을 그린다.
결과는 JSON 으로만 낸다.

[일봉] 날짜 시가 고가 저가 종가 거래량 (오래된 순, 최근 ${rows.length}개)
${rows.join("\n")}

[기준값]
- 공모가(ipo): ${ipo ?? "없음"}
- 사용자가 입력한 고점(peak): ${settings.peak ?? "없음"} · 분할매수 단계: 고점 대비 -${settings.steps.join("%, -")}%
- 마지막 종가(last): ${candles.at(-1)?.close ?? "없음"}

[지금 차트의 그림] id · 종류 · 이름 · 누가
${drawings.map((d) => `${d.id} · ${KIND_LABEL[d.data.kind]} · ${d.label ?? "-"} · ${d.source === "ai" ? "AI" : "직접"}`).join("\n") || "(없음)"}

[투자 원칙] (명령이 원칙을 언급할 때만 참고)
${principles.map((p, i) => `${i + 1}. ${p.title}${p.body ? ` — ${p.body.replace(/\n/g, " / ")}` : ""}`).join("\n") || "(없음)"}

[명령]
${command}

[작도 규칙]
- 가격은 숫자를 직접 쓰지 말고 기준으로 지정한다. 실제 숫자는 프로그램이 계산한다.
  base: open|high|low|close(+date: 그 날 봉) · max_high|min_low(+from/to: 기간 최고가·최저가, 생략하면 전체)
        · peak(사용자 고점) · ipo(공모가) · last(마지막 종가) · value(+value: 사용자가 명령에 숫자를 직접 말했을 때만)
        · bb_upper|bb_middle|bb_lower(+date, 생략하면 마지막 봉: 볼린저 밴드 ${bbPeriod}일·2σ 상단·중심·하단. 봉 ${bbPeriod}개부터)
  pct: 기준 대비 퍼센트 (예: 고점 -10% → base peak, pct -10)
- op=add 의 kind
  - hline: price
  - trend: a, b (각각 date 와 price). 고점끼리 잇는 선은 각 날의 high, 저점끼리는 low. 앞으로 연장하려면 extend=true
  - zone: top, bottom 가격과 from, to 날짜 (생략하면 전체 기간)
  - text: date, price, text (짧게)
  label 은 짧은 이름(예: "고점 -10%"), color 는 accent(파랑, 기본)|up(빨강, 저항·고점)|down(초록, 지지·저점)|warn(주황, 주의)
- op=delete: id 로 AI 가 그린 그림 하나 삭제. op=clear: AI 가 그린 그림 모두 삭제. 사용자가 지우라고 할 때만 쓴다.
  직접 그린 그림은 지울 수 없다 (지우라고 하면 reply 에 화면 목록에서 직접 지우라고 안내).
- op=set_peak: 고점 저장 (price 기준, steps 는 사용자가 단계를 말했을 때만). 고점을 정하라는 명령에만 쓴다.
- 날짜는 위 일봉에 있는 YYYY-MM-DD 를 쓴다. 고점·저점을 고를 때는 일봉에서 실제로 찾는다.
- reply: 무엇을 그렸는지 한국어 1~3문장 (어느 날의 고점·저점, 어떤 기준 ± 몇 % 인지). 가격 숫자는 쓰지 않는다
  (실제 가격은 프로그램이 계산해 그림 목록에 보여준다). 매수·매도 권유나 가격 예측은 하지 않는다.
  명령이 그릴 수 없는 것이면 actions 를 비우고 이유를 reply 에 쓴다.`;
}

export interface CommandResult {
  reply: string;
  added: number;
  changes: string[]; // 지우거나 바꾼 것 (화면에 따로 보여 준다)
  failed: string[];
}

export async function runChartCommand(company: Company, command: string, opts: { bbPeriod: number }): Promise<CommandResult> {
  const pool = getPool();
  const [candles, settings, drawings, principles] = await Promise.all([
    fetchCandles(company),
    getSettings(company.id),
    listDrawings(company.id),
    pool.query<{ title: string; body: string }>("SELECT title, body FROM principles ORDER BY position, id"),
  ]);
  if (candles.length === 0) throw new Error("일봉을 불러오지 못했습니다");
  const out = await askClaude<{ reply: string; actions: AiAction[] }>(
    commandPrompt(company, command, candles, settings, drawings, principles.rows, opts.bbPeriod),
    COMMAND_SCHEMA,
  );

  const ctx: Ctx = {
    candles,
    peak: settings.peak,
    ipo: CHART_CONFIG[company.id]?.ipoPrice,
    commandNumbers: (command.replaceAll(",", "").match(/\d+(?:\.\d+)?/g) ?? []).map(Number),
    bbPeriod: opts.bbPeriod,
  };
  const failed: string[] = [];
  const changes: string[] = [];
  let added = 0;
  for (const a of out.actions) {
    try {
      if (a.op === "add") {
        await insertDrawing(company.id, {
          data: toDrawing(a, ctx),
          label: a.label?.slice(0, 40) || null,
          color: DRAWING_COLORS.includes(a.color as DrawingColor) ? a.color : "accent",
          source: "ai",
          prompt: command.slice(0, 300),
        });
        added++;
      } else if (a.op === "delete" && typeof a.id === "number") {
        // AI 는 AI 가 그린 그림만 지운다
        const target = drawings.find((d) => d.id === a.id);
        if (target?.source !== "ai") throw new Error("직접 그린 그림은 아래 목록에서 직접 지워 주세요");
        if (await deleteDrawings(company.id, { id: a.id }, true)) changes.push(`삭제: ${target.label ?? KIND_LABEL[target.data.kind]}`);
      } else if (a.op === "clear") {
        const n = await deleteDrawings(company.id, { scope: "ai" }, true);
        changes.push(`AI 그림 ${n}개 삭제${a.scope === "all" ? " (직접 그린 그림은 남겨 둠)" : ""}`);
      } else if (a.op === "set_peak") {
        const peak = resolvePrice(a.price, ctx);
        const steps = a.steps?.filter((s) => s > 0 && s < 100).slice(0, 8);
        const next = { peak, steps: steps?.length ? steps : settings.steps };
        await saveSettings(company.id, next);
        changes.push(`고점 ${ctx.peak ?? "없음"} → ${peak} (단계 −${next.steps.join("%, −")}%)`);
        ctx.peak = peak; // 같은 명령 안의 다음 그림이 새 고점을 쓰도록
      }
    } catch (e) {
      failed.push(`${a.label ?? a.kind ?? a.op}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { reply: out.reply, added, changes, failed };
}
