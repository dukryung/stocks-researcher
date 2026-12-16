// 차트 화면과 서버가 같이 쓰는 타입·계산 (서버 전용 모듈을 import 하지 않는다).

// 트레이딩뷰식 차트를 켠 종목 (이 순서로 탭이 나온다). ipo: 공모가·상장일 (공모가 기준선, AI 작도의 'ipo' 기준).
// aliases: 일기에서 이 종목으로 찾을 영문 이름 (뉴스 검색어에 없는 것만, 예: "Meta Platforms" 외에 "Meta")
export const CHART_CONFIG: Record<string, { ipoPrice?: number; ipoDate?: string; aliases?: string[] }> = {
  anthropic: { ipoPrice: 83, ipoDate: "2026-11-19" },
  nvidia: {},
  micron: {},
  spacex: { ipoPrice: 135, ipoDate: "2026-06-12" },
  intel: {},
  oracle: {},
  google: {},
  amazon: {},
  meta: { aliases: ["Meta"] },
};
export const CHART_IDS = Object.keys(CHART_CONFIG);

export type DrawingKind = "hline" | "trend" | "zone" | "text";
export type DrawingColor = "accent" | "up" | "down" | "warn";
export const DRAWING_COLORS: DrawingColor[] = ["accent", "up", "down", "warn"];
// globals.css 토큰 (밝게·어둡게 모두 대응)
export const COLOR_VAR: Record<DrawingColor, string> = {
  accent: "var(--accent)",
  up: "var(--up)",
  // 하락색(--down)은 파랑(accent)과 거의 같아 지지선은 초록으로
  down: "var(--mood-on)",
  warn: "var(--eyebrow)",
};
export const COLOR_LABEL: Record<DrawingColor, string> = { accent: "파랑", up: "빨강", down: "초록", warn: "주황" };
export const KIND_LABEL: Record<DrawingKind, string> = { hline: "수평선", trend: "추세선", zone: "구간", text: "텍스트" };

export interface ChartPoint {
  date: string; // YYYY-MM-DD
  price: number;
}

export type DrawingData =
  | { kind: "hline"; price: number }
  | { kind: "trend"; a: ChartPoint; b: ChartPoint; extend: boolean }
  | { kind: "zone"; top: number; bottom: number; from: string; to: string }
  | { kind: "text"; date: string; price: number; text: string };

export interface Drawing {
  id: number;
  data: DrawingData;
  label: string | null;
  color: DrawingColor;
  source: "user" | "ai";
  prompt: string | null;
}

export interface ChartSettings {
  peak: number | null;
  steps: number[]; // 고점 대비 하락 %
}

export const DEFAULT_STEPS = [10, 20, 30];

// 고점 분할매수 가격선: 숫자는 코드가 계산한다.
export function peakLevels(s: ChartSettings): { step: number; price: number }[] {
  if (!s.peak) return [];
  return s.steps.map((step) => ({ step, price: s.peak! * (1 - step / 100) }));
}

// 볼린저 밴드: 중심 = n일 이동평균, 상·하단 = 중심 ± k × n일 표준편차(모표준편차, 통상 방식).
// 봉이 n개 이상인 날부터 값이 있다. 결과는 candles 와 같은 길이 (값이 없는 날은 null).
export const BB_PERIOD = 20;
// 고를 수 있는 기간. 상장 직후처럼 봉이 20개보다 적으면 화면은 10일로 시작한다.
export const BB_PERIODS = [10, 20] as const;
export const defaultBbPeriod = (bars: number) => (bars >= BB_PERIOD ? BB_PERIOD : BB_PERIODS[0]);
export const BB_K = 2;
export interface BollingerPoint {
  upper: number;
  middle: number;
  lower: number;
}

export function bollinger(closes: number[], n = BB_PERIOD, k = BB_K): (BollingerPoint | null)[] {
  return closes.map((_, i) => {
    if (i < n - 1) return null;
    const win = closes.slice(i - n + 1, i + 1);
    const mean = win.reduce((s, v) => s + v, 0) / n;
    const sd = Math.sqrt(win.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
    return { upper: mean + k * sd, middle: mean, lower: mean - k * sd };
  });
}

const DAY = 86_400_000;
const toUtc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);

// 거래일 날짜 ↔ 차트 위치(봉 번호). 마지막 봉 뒤(미래)는 주말을 건너뛴 평일로 이어 센다.
export function dateToIndex(dates: string[], date: string): number {
  if (dates.length === 0) return 0;
  const last = dates[dates.length - 1];
  if (date > last) {
    let n = 0;
    for (let t = toUtc(last) + DAY; t <= toUtc(date); t += DAY) {
      const wd = new Date(t).getUTCDay();
      if (wd !== 0 && wd !== 6) n++;
    }
    return dates.length - 1 + n;
  }
  // 그 날짜 이하의 마지막 거래일 (휴장일이면 직전 거래일)
  let lo = 0;
  let hi = dates.length - 1;
  if (date < dates[0]) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (dates[mid] <= date) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function indexToDate(dates: string[], index: number): string {
  if (dates.length === 0) return "";
  const i = Math.round(index);
  if (i <= 0) return dates[0];
  if (i < dates.length) return dates[i];
  let n = i - (dates.length - 1);
  let t = toUtc(dates[dates.length - 1]);
  while (n > 0) {
    t += DAY;
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n--;
  }
  return fromUtc(t);
}
