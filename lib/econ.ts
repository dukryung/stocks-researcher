// "올해의 흐름" 차트 데이터. 모두 FRED(세인트루이스 연은) 공개 CSV 에서 받는다 (키 불필요).
// FRED 는 하루 한두 번 갱신되므로 계열별로 6시간 메모리에 캐시한다.

export const TREND_START = "2026-01-01";

const FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv";
const TTL_MS = 6 * 3_600_000;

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

// 전년 같은 달 대비 상승률(%). 월별 지수 계열용.
function yoy(series: Obs[]): Obs[] {
  const byMonth = new Map(series.map((o) => [o.date.slice(0, 7), o.value]));
  return series.flatMap((o) => {
    const y = Number(o.date.slice(0, 4));
    const prev = byMonth.get(`${y - 1}${o.date.slice(4, 7)}`);
    return prev ? [{ date: o.date, value: (o.value / prev - 1) * 100 }] : [];
  });
}

function prevMonth(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

// 전월 대비 증감. 월별 수준 계열용. 직전 달이 빠져 있으면(셧다운 등) 두 달치 증감이 한 달 값으로
// 보이지 않도록 그 달은 건너뛴다.
function monthlyChange(series: Obs[]): Obs[] {
  const byMonth = new Map(series.map((o) => [o.date.slice(0, 7), o.value]));
  return series.flatMap((o) => {
    const prev = byMonth.get(prevMonth(o.date));
    return prev === undefined ? [] : [{ date: o.date, value: o.value - prev }];
  });
}

const since = (series: Obs[]) => series.filter((o) => o.date >= TREND_START);

export interface TrendSeries {
  key: string;
  label: string;
  // 1·2·3: 정해진 순서의 계열 색 (globals.css --series-N)
  slot: 1 | 2 | 3;
}

export interface TrendChart {
  id: string;
  title: string;
  unit: string; // 축·툴팁 표시: "%", "천 명", ""
  decimals: number;
  note: string;
  frequency: "monthly" | "daily";
  // 머리말 요약: pp = 연초 대비 %p, pct = 연초 대비 %, sum = 올해 누적
  summary: "pp" | "pct" | "sum";
  series: TrendSeries[];
  // 날짜 오름차순, 값이 없는 계열은 null
  rows: Record<string, string | number | null>[];
  step?: string[]; // 계단형으로 그릴 계열 (기준금리)
  zeroLine?: boolean;
  // summary "sum" 에 쓰는 올해 누적. 월별 증감의 합이 아니라 수준 차이로 계산해 빠진 달이 있어도 맞다.
  total?: number;
  error?: string;
}

type Loaded = { key: string; data: Obs[] }[] | { series: { key: string; data: Obs[] }[]; total?: number };

function merge(series: { key: string; data: Obs[] }[]) {
  const rows = new Map<string, Record<string, string | number | null>>();
  for (const s of series) {
    for (const o of s.data) {
      const row = rows.get(o.date) ?? { date: o.date };
      row[s.key] = o.value;
      rows.set(o.date, row);
    }
  }
  const keys = series.map((s) => s.key);
  return [...rows.values()]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((r) => {
      for (const k of keys) if (!(k in r)) r[k] = null;
      return r;
    });
}

async function chart(base: Omit<TrendChart, "rows" | "error" | "total">, load: () => Promise<Loaded>): Promise<TrendChart> {
  try {
    const loaded = await load();
    if (Array.isArray(loaded)) return { ...base, rows: merge(loaded) };
    return { ...base, rows: merge(loaded.series), total: loaded.total };
  } catch (e) {
    console.error(`[econ] ${base.id}:`, e);
    return { ...base, rows: [], error: "데이터를 불러오지 못했습니다" };
  }
}

export async function fetchTrendCharts(): Promise<TrendChart[]> {
  return Promise.all([
    chart(
      {
        id: "cpi",
        frequency: "monthly",
        summary: "pp",
        title: "물가 상승률",
        unit: "%",
        decimals: 1,
        note: "전년 같은 달 대비 · 월별 · CPI(CPIAUCSL), 근원 CPI(CPILFESL, 식품·에너지 제외) · 2025년 10월 CPI가 발표되지 않아 2026년 10월 상승률은 계산할 수 없습니다",
        series: [
          { key: "cpi", label: "CPI", slot: 1 },
          { key: "core", label: "근원 CPI", slot: 2 },
        ],
      },
      async () => {
        const [cpi, core] = await Promise.all([fetchFred("CPIAUCSL", "2025-01-01"), fetchFred("CPILFESL", "2025-01-01")]);
        return [
          { key: "cpi", data: since(yoy(cpi)) },
          { key: "core", data: since(yoy(core)) },
        ];
      },
    ),
    chart(
      {
        id: "rates",
        frequency: "daily",
        summary: "pp",
        title: "금리",
        unit: "%",
        decimals: 2,
        note: "일별 · 기준금리 목표 상단(DFEDTARU), 국채 2년물(DGS2)·10년물(DGS10)",
        series: [
          { key: "fed", label: "기준금리", slot: 1 },
          { key: "y2", label: "2년물", slot: 2 },
          { key: "y10", label: "10년물", slot: 3 },
        ],
        step: ["fed"],
      },
      async () => {
        const [fed, y2, y10] = await Promise.all([
          fetchFred("DFEDTARU", TREND_START),
          fetchFred("DGS2", TREND_START),
          fetchFred("DGS10", TREND_START),
        ]);
        return [
          { key: "fed", data: fed },
          { key: "y2", data: y2 },
          { key: "y10", data: y10 },
        ];
      },
    ),
    chart(
      {
        id: "unrate",
        frequency: "monthly",
        summary: "pp",
        title: "실업률",
        unit: "%",
        decimals: 1,
        note: "월별 · UNRATE",
        series: [{ key: "unrate", label: "실업률", slot: 1 }],
      },
      async () => [{ key: "unrate", data: await fetchFred("UNRATE", TREND_START) }],
    ),
    chart(
      {
        id: "payrolls",
        frequency: "monthly",
        summary: "sum",
        title: "비농업 고용 증감",
        unit: "천 명",
        decimals: 0,
        note: "전월 대비 · 월별 · PAYEMS",
        series: [{ key: "payrolls", label: "고용 증감", slot: 1 }],
        zeroLine: true,
      },
      async () => {
        const levels = await fetchFred("PAYEMS", "2025-12-01");
        const base = levels.find((o) => o.date.startsWith("2025-12"));
        const latest = levels.at(-1);
        return {
          series: [{ key: "payrolls", data: since(monthlyChange(levels)) }],
          // 2025년 12월 수준이 없으면 누적은 표시하지 않는다
          total: base && latest && latest !== base ? latest.value - base.value : undefined,
        };
      },
    ),
    chart(
      {
        id: "nasdaq",
        frequency: "daily",
        summary: "pct",
        title: "나스닥 종합",
        unit: "",
        decimals: 2,
        note: "일별 종가 · NASDAQCOM",
        series: [{ key: "nasdaq", label: "나스닥", slot: 1 }],
      },
      async () => [{ key: "nasdaq", data: await fetchFred("NASDAQCOM", TREND_START) }],
    ),
    chart(
      {
        id: "sp500",
        frequency: "daily",
        summary: "pct",
        title: "S&P 500",
        unit: "",
        decimals: 2,
        note: "일별 종가 · SP500",
        series: [{ key: "sp500", label: "S&P 500", slot: 1 }],
      },
      async () => [{ key: "sp500", data: await fetchFred("SP500", TREND_START) }],
    ),
  ]);
}
