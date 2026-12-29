// "오늘의 세계": 정치·지정학 이슈 정리의 타입·이름표·위험 온도 계산 (화면과 수집이 함께 쓴다).
// Claude 는 기사 분류와 이슈 정리·해석만 하고, 위험 온도·며칠째·지표 변화 같은 숫자는 코드가 정한다.

// 지역은 이 순서(사용자가 정한 중요도 순)로 보여준다. 여섯 지역 밖의 큰 사건(중동·러시아 등)은 '기타 글로벌'로 맨 뒤.
export const WORLD_REGIONS = ["us", "cn", "kr", "jp", "eu", "latam", "global"] as const;
export type WorldRegion = (typeof WORLD_REGIONS)[number];
export const REGION_LABEL: Record<WorldRegion, string> = {
  us: "미국",
  cn: "중국",
  kr: "한국",
  jp: "일본",
  eu: "유럽",
  latam: "남미",
  global: "기타 글로벌",
};

export const WORLD_TYPES = ["conflict", "trade", "politics", "diplomacy", "policy"] as const;
export type WorldType = (typeof WORLD_TYPES)[number];
export const TYPE_LABEL: Record<WorldType, string> = {
  conflict: "분쟁·안보",
  trade: "제재·무역",
  politics: "선거·정치",
  diplomacy: "외교·회담",
  policy: "정책·규제",
};

// 시장으로 번지는 경로
export const WORLD_IMPACTS = ["oil", "chips", "rates", "fx", "defense", "equities"] as const;
export type WorldImpact = (typeof WORLD_IMPACTS)[number];
export const IMPACT_LABEL: Record<WorldImpact, string> = {
  oil: "유가·에너지",
  chips: "반도체 공급망",
  rates: "금리·달러",
  fx: "환율",
  defense: "방산",
  equities: "증시 전반",
};

export const TREND_LABEL = { new: "새 이슈", escalating: "격화", easing: "완화", steady: "이어짐" } as const;
export type WorldTrend = keyof typeof TREND_LABEL;

export interface WorldIssue {
  key: string; // 며칠 이어지는 같은 이슈를 잇는 이름표 (예: us-china-chip-controls)
  title: string;
  region: WorldRegion;
  type: WorldType;
  severity: 1 | 2 | 3;
  what: string; // 무슨 일인지
  why: string; // 왜 시장에 중요한지
  watch: string; // 앞으로 지켜볼 것 (없으면 빈 문자열)
  trend: WorldTrend;
  impacts: WorldImpact[];
  indicators: string[]; // 관련 지표 id (lib/macro MACRO_INDICATORS)
  companies: string[]; // 관련 관심 기업 id
  days: number; // 코드 계산: 전날부터 이어서 다룬 날 수 (중간에 빠지면 1부터 다시)
  first_date: string; // 코드 계산: 최근 7일 안에서 처음 다룬 날
}

export type WorldRisk = "low" | "elevated" | "high";
export const RISK_LABEL: Record<WorldRisk, string> = { low: "낮음", elevated: "보통", high: "높음" };

export interface WorldSummary {
  risk: WorldRisk;
  risk_basis: { severe: number; moderate: number; regions: number }; // severe = 중요도 3 이슈 수
  issues: WorldIssue[];
}

// 위험 온도 (코드 규칙): 중요도 3 이슈가 2개 이상이면 높음, 1개이거나 중요도 2 이슈가 3개 이상이면 보통, 아니면 낮음.
export function worldRisk(issues: Pick<WorldIssue, "severity" | "region">[]): Pick<WorldSummary, "risk" | "risk_basis"> {
  const severe = issues.filter((i) => i.severity === 3).length;
  const moderate = issues.filter((i) => i.severity === 2).length;
  const regions = new Set(issues.map((i) => i.region)).size;
  const risk: WorldRisk = severe >= 2 ? "high" : severe === 1 || moderate >= 3 ? "elevated" : "low";
  return { risk, risk_basis: { severe, moderate, regions } };
}

// 화면 순서: 지역 순서 → 중요도 높은 순
export function sortIssues<T extends Pick<WorldIssue, "region" | "severity">>(issues: T[]): T[] {
  return [...issues].sort((a, b) => WORLD_REGIONS.indexOf(a.region) - WORLD_REGIONS.indexOf(b.region) || b.severity - a.severity);
}
