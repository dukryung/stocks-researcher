// "올해의 흐름" 데이터. 모두 FRED(세인트루이스 연은) 공개 CSV 에서 받는다 (키 불필요).
// 화면은 시간축을 공유하는 창 5개: ① 금리·물가·고용(모두 %) ② 신규 실업수당 청구(건수) ③ 나스닥 100 ④ S&P 500(지수 그대로)
// ⑤ 유가(WTI·브렌트). 금리 → 그대로(%), 물가·고용 → 전년 대비 %, 실업률 → 그대로(%), 청구 건수·주가 지수·유가 → 그대로.
// FRED 는 하루 한두 번 갱신되므로 계열별로 6시간 메모리에 캐시한다.

export const TREND_START = "2026-01-01";

const FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv";
const TTL_MS = 6 * 3_600_000;

// FRED 에 아직 반영되지 않은 FOMC 결정 (연준 발표 기준). FRED 가 그 적용일 이후 값을 갖게 되면 FRED 값을 쓴다.
// 새 결정이 나왔는데 FRED 반영 전에 그래프에 넣고 싶으면 여기에 추가한다.
const FOMC_DECISIONS = [
  // 2026-12-09 FOMC: 0.25%p 인상, 4.00~4.25%, 12월 10일부터 적용 (federalreserve.gov 성명)
  { announced: "2026-12-09", effective: "2026-12-10", lower: 4.0, upper: 4.25 },
];

interface Obs {
  date: string; // YYYY-MM-DD
  value: number;
}

const cache = new Map<string, { at: number; data: Obs[] }>();

async function fetchFred(id: string, start: string): Promise<Obs[]> {
  const key = `${id}@${start}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const res = await fetch(`${FRED_CSV}?id=${id}&cosd=${start}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`FRED ${id} ${res.status}`);
  // 줄 끝이 CRLF 여도 "\r" 이 0 으로 읽히지 않게 줄과 값을 모두 trim 한다.
  const [header, ...lines] = (await res.text()).trim().split(/\r?\n/).map((l) => l.trim());
  // 점검·차단 페이지처럼 200 이지만 CSV 가 아닌 응답은 오류로 보고 캐시하지 않는다.
  if (header !== `observation_date,${id}`) throw new Error(`FRED ${id}: CSV 가 아닌 응답 (${header?.slice(0, 60)})`);
  // 휴장일 등은 값이 비어 있다.
  const data = lines
    .map((l) => l.split(",").map((c) => c.trim()))
    .filter(([date, v]) => /^\d{4}-\d{2}-\d{2}$/.test(date ?? "") && v !== undefined && v !== "" && v !== ".")
    .map(([date, v]) => ({ date, value: Number(v) }))
    .filter((o) => Number.isFinite(o.value));
  if (data.length === 0) throw new Error(`FRED ${id}: 관측값 없음`);
  cache.set(key, { at: Date.now(), data });
  return data;
}

// 전년 같은 달 대비 증가율(%). 월별 수준 계열용. 1년 전 값이 없는 달(예: 셧다운으로 미발표)은 건너뛴다.
function yoy(series: Obs[]): Obs[] {
  const byMonth = new Map(series.map((o) => [o.date.slice(0, 7), o.value]));
  return series.flatMap((o) => {
    const y = Number(o.date.slice(0, 4));
    const prev = byMonth.get(`${y - 1}${o.date.slice(4, 7)}`);
    return prev ? [{ date: o.date, value: (o.value / prev - 1) * 100 }] : [];
  });
}

const since = (series: Obs[]) => series.filter((o) => o.date >= TREND_START);

// FRED 반영 전 FOMC 결정을 금리 계열 끝에 붙인다.
function withDecisions(series: Obs[], bound: "lower" | "upper"): Obs[] {
  const last = series.at(-1)?.date ?? "";
  const extra = FOMC_DECISIONS.filter((d) => d.effective > last).map((d) => ({ date: d.effective, value: d[bound] }));
  return [...series, ...extra];
}

// rates·macro: 맨 위 % 창 / claims: 신규 실업수당 청구 창(건수) / stocks: 지수마다 창 하나 / oil: 유가 창 하나(WTI·브렌트, 달러/배럴)
export type TrendGroup = "rates" | "macro" | "claims" | "stocks" | "oil";

export interface TrendSeries {
  key: string;
  label: string;
  group: TrendGroup;
  // 1~8: 정해진 순서의 categorical 계열 색 (globals.css --series-N)
  slot: number;
  basis: string; // % 의 의미
  monthly?: boolean;
  weekly?: boolean; // 주간 지표: 기준일이 토요일(주 마지막 날)이라 다음 값까지 이어 그린다
  step?: boolean;
}

export interface RateDecision {
  date: string; // 적용일
  announced?: string; // FRED 반영 전 결정이면 발표일
  lower: number;
  upper: number;
  prevLower: number;
  prevUpper: number;
}

export interface CombinedTrend {
  series: TrendSeries[]; // 데이터를 받은 계열만
  failed: string[]; // 받지 못한 계열 이름
  rows: Record<string, string | number | null>[];
  decisions: RateDecision[];
}

const SERIES: (TrendSeries & { load: () => Promise<Obs[]> })[] = [
  {
    key: "fed",
    label: "기준금리",
    group: "rates",
    slot: 1,
    basis: "목표 범위 상단",
    step: true,
    load: async () => withDecisions(await fetchFred("DFEDTARU", TREND_START), "upper"),
  },
  { key: "y2", label: "국채 2년물", group: "rates", slot: 2, basis: "금리", load: () => fetchFred("DGS2", TREND_START) },
  { key: "y10", label: "국채 10년물", group: "rates", slot: 3, basis: "금리", load: () => fetchFred("DGS10", TREND_START) },
  {
    key: "cpi",
    label: "물가(CPI)",
    group: "macro",
    slot: 4,
    basis: "전년 대비 상승률",
    monthly: true,
    load: async () => since(yoy(await fetchFred("CPIAUCSL", "2025-01-01"))),
  },
  {
    key: "unrate",
    label: "실업률",
    group: "macro",
    slot: 5,
    basis: "실업률",
    monthly: true,
    load: () => fetchFred("UNRATE", TREND_START),
  },
  {
    key: "payrolls",
    label: "고용(비농업)",
    group: "macro",
    slot: 6,
    basis: "전년 대비 증가율",
    monthly: true,
    load: async () => since(yoy(await fetchFred("PAYEMS", "2025-01-01"))),
  },
  // 신규 실업수당 청구 (주간, 계절조정, 건수): 주간 수치와 4주 이동평균
  {
    key: "claims",
    label: "주간 청구",
    group: "claims",
    slot: 1,
    basis: "주간 신규 실업수당 청구 건수 (계절조정)",
    weekly: true,
    load: () => fetchFred("ICSA", TREND_START),
  },
  {
    key: "claims4w",
    label: "4주 평균",
    group: "claims",
    slot: 2,
    basis: "4주 이동평균",
    weekly: true,
    load: () => fetchFred("IC4WSA", TREND_START),
  },
  // 주가 지수는 % 가 아니라 종가 그대로, 각자 아래 창에 그린다.
  {
    key: "ndx",
    label: "나스닥 100",
    group: "stocks",
    slot: 1,
    basis: "일별 종가",
    load: () => fetchFred("NASDAQ100", TREND_START),
  },
  {
    key: "sp500",
    label: "S&P 500",
    group: "stocks",
    slot: 1,
    basis: "일별 종가",
    load: () => fetchFred("SP500", TREND_START),
  },
  // 유가: 달러/배럴, 한 창에 두 선
  { key: "wti", label: "WTI", group: "oil", slot: 1, basis: "일별 현물가 (달러/배럴)", load: () => fetchFred("DCOILWTICO", TREND_START) },
  {
    key: "brent",
    label: "브렌트유",
    group: "oil",
    slot: 2,
    basis: "일별 현물가 (달러/배럴)",
    load: () => fetchFred("DCOILBRENTEU", TREND_START),
  },
];

// 기준금리 상단·하단이 바뀐 날 = 금리 결정
async function rateDecisions(): Promise<RateDecision[]> {
  const [upper, lower] = await Promise.all([
    fetchFred("DFEDTARU", TREND_START).then((s) => withDecisions(s, "upper")),
    fetchFred("DFEDTARL", TREND_START).then((s) => withDecisions(s, "lower")),
  ]);
  const lowerOn = new Map(lower.map((o) => [o.date, o.value]));
  const decisions: RateDecision[] = [];
  for (let i = 1; i < upper.length; i++) {
    if (upper[i].value === upper[i - 1].value) continue;
    const pending = FOMC_DECISIONS.find((d) => d.effective === upper[i].date);
    decisions.push({
      date: upper[i].date,
      announced: pending?.announced,
      upper: upper[i].value,
      lower: lowerOn.get(upper[i].date) ?? upper[i].value - 0.25,
      prevUpper: upper[i - 1].value,
      prevLower: lowerOn.get(upper[i - 1].date) ?? upper[i - 1].value - 0.25,
    });
  }
  return decisions;
}

export async function fetchCombinedTrend(): Promise<CombinedTrend> {
  const [loaded, decisions] = await Promise.all([
    Promise.allSettled(SERIES.map((s) => s.load())),
    rateDecisions().catch((e) => {
      console.error("[econ] 금리 결정:", e);
      return [] as RateDecision[];
    }),
  ]);

  const series: TrendSeries[] = [];
  const failed: string[] = [];
  const rows = new Map<string, Record<string, string | number | null>>();
  loaded.forEach((r, i) => {
    const { load: _load, ...def } = SERIES[i];
    void _load;
    if (r.status === "rejected" || r.value.length === 0) {
      console.error(`[econ] ${def.key}:`, r.status === "rejected" ? r.reason : "빈 계열");
      failed.push(def.label);
      return;
    }
    series.push(def);
    for (const o of r.value) {
      const row = rows.get(o.date) ?? { date: o.date };
      row[def.key] = o.value;
      rows.set(o.date, row);
    }
  });

  const keys = series.map((s) => s.key);
  const sorted = [...rows.values()]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((r) => {
      for (const k of keys) if (!(k in r)) r[k] = null;
      return r;
    });

  return { series, failed, rows: sorted, decisions };
}
