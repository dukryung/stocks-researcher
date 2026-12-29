import { XMLParser } from "fast-xml-parser";
import type { Company } from "./companies";

// Google News RSS 검색. 기업명 + (MOU·투자·제휴 키워드 OR 경영진 이름) 으로 영어·한국어 두 번 검색한다.

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const KEYWORDS_EN = ["MOU", "partnership", "agreement", "deal", "invest", "investment", "acquisition", "stake", "CEO"];
const KEYWORDS_KO = ["MOU", "협약", "제휴", "협력", "투자", "인수", "지분", "계약", "CEO", "대표"];

// 한 피드에서 가져올 최대 기사 수 (최신순)
const MAX_PER_FEED = 30;

export interface RawArticle {
  url: string;
  title: string;
  source: string | null;
  publishedAt: Date;
  lang: "en" | "ko";
}

const parser = new XMLParser({ ignoreAttributes: false });

function buildQuery(base: string, keywords: string[], execNames: string[]): string {
  const terms = [...keywords, ...execNames.map((n) => `"${n}"`)];
  return `${base} (${terms.join(" OR ")}) when:3d`;
}

// 동시에 여러 검색을 보내면 Google News 가 429 로 거절한다. 그때는 잠시 기다렸다 다시 시도한다.
const RETRY_DELAYS_MS = [3000, 8000];

async function fetchRss(url: string, query: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.text();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= RETRY_DELAYS_MS.length) throw new Error(`Google News ${res.status}: ${query}`);
    await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
  }
}

async function fetchFeed(query: string, lang: "en" | "ko", max = MAX_PER_FEED): Promise<RawArticle[]> {
  const locale = lang === "en" ? "hl=en-US&gl=US&ceid=US:en" : "hl=ko&gl=KR&ceid=KR:ko";
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${locale}`;
  const xml = parser.parse(await fetchRss(url, query));
  const raw = xml?.rss?.channel?.item ?? [];
  const items: Record<string, unknown>[] = Array.isArray(raw) ? raw : [raw];

  return items
    .map((it) => {
      const source = it.source as { "#text"?: string } | string | undefined;
      const sourceName = typeof source === "string" ? source : (source?.["#text"] ?? null);
      let title = String(it.title ?? "");
      // 제목 끝의 " - 출처" 는 source 와 중복이라 떼어낸다.
      if (sourceName && title.endsWith(` - ${sourceName}`)) title = title.slice(0, -(sourceName.length + 3));
      return {
        url: String(it.link),
        title,
        source: sourceName,
        publishedAt: new Date(String(it.pubDate)),
        lang,
      };
    })
    .filter((a) => a.url && a.title && !Number.isNaN(a.publishedAt.getTime()))
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .slice(0, max);
}

function dedupeSince(articles: RawArticle[], since: Date): RawArticle[] {
  const seen = new Set<string>();
  return articles.filter((a) => {
    if (a.publishedAt < since || seen.has(a.url)) return false;
    seen.add(a.url);
    return true;
  });
}

export async function fetchCompanyNews(company: Company, since: Date): Promise<RawArticle[]> {
  const [en, ko] = await Promise.all([
    fetchFeed(buildQuery(company.newsEn, KEYWORDS_EN, company.executives.map((e) => e.en)), "en"),
    fetchFeed(buildQuery(company.newsKo, KEYWORDS_KO, company.executives.map((e) => e.ko)), "ko"),
  ]);
  return dedupeSince([...en, ...ko], since);
}

// 매크로 이슈 검색어. 주제별로 나눠 검색해야 한 주제(예: 증시 시황)가 결과를 독차지하지 않는다.
const MACRO_QUERIES: { q: string; lang: "en" | "ko" }[] = [
  { q: '(Fed OR FOMC OR "Federal Reserve" OR Powell OR "rate cut" OR "rate hike") when:2d', lang: "en" },
  { q: '("Treasury yields" OR "bond market" OR "10-year yield") when:2d', lang: "en" },
  { q: '(CPI OR inflation OR "jobs report" OR payrolls OR GDP OR recession) when:2d', lang: "en" },
  { q: '(tariff OR "trade war" OR sanctions OR "oil prices" OR OPEC OR "dollar index") when:2d', lang: "en" },
  { q: '("Wall Street" OR "S&P 500" OR "stock market" OR "Nasdaq") (stocks OR futures) when:1d', lang: "en" },
  { q: '(연준 OR FOMC OR 파월 OR "미국 금리" OR "국채 금리") when:2d', lang: "ko" },
  { q: "(환율 OR 원달러 OR 한국은행 OR 기준금리 OR 외환) when:2d", lang: "ko" },
  { q: '(코스피 OR 증시 OR "외국인 매도" OR "외국인 순매수") when:1d', lang: "ko" },
  { q: '(물가 OR 고용지표 OR 관세 OR 유가 OR "경기 침체") when:2d', lang: "ko" },
];
const MAX_PER_MACRO_FEED = 15;

// 정치·지정학 검색어 ("오늘의 세계"). 지역별로 나눠 한 지역이 결과를 독차지하지 않게 한다.
// 검색 범위는 3일 (백필도 같은 검색으로 한다). 실제 대상은 since 이후 기사.
const WORLD_QUERIES: { q: string; lang: "en" | "ko" }[] = [
  { q: '("White House" OR Trump OR Congress OR "Supreme Court" OR "executive order") (tariff OR sanctions OR policy OR bill OR shutdown) when:3d', lang: "en" },
  { q: '(China OR Beijing OR "Xi Jinping") (Taiwan OR "export controls" OR sanctions OR military OR "trade talks") when:3d', lang: "en" },
  { q: '("North Korea" OR "South Korea" OR Seoul OR Pyongyang) (missile OR election OR tariff OR summit OR president) when:3d', lang: "en" },
  { q: '(Japan OR Tokyo) ("prime minister" OR election OR defense OR China OR tariff OR diet) when:3d', lang: "en" },
  { q: '(EU OR "European Union" OR NATO OR Germany OR France OR Britain) (sanctions OR election OR tariff OR defense OR government) when:3d', lang: "en" },
  { q: '(Brazil OR Mexico OR Argentina OR Venezuela OR Chile OR Colombia) (election OR tariff OR protest OR sanctions OR government) when:3d', lang: "en" },
  { q: '(Iran OR Israel OR Gaza OR "Middle East" OR Russia OR Ukraine OR "Red Sea" OR Hormuz) (attack OR strike OR ceasefire OR sanctions OR talks) when:3d', lang: "en" },
  { q: "(트럼프 OR 백악관 OR 미국 의회) (관세 OR 제재 OR 행정명령 OR 정책) when:3d", lang: "ko" },
  { q: "(중국 OR 시진핑 OR 대만) (수출통제 OR 제재 OR 군사 OR 무역협상) when:3d", lang: "ko" },
  { q: "(북한 OR 대통령실 OR 국회 OR 한미) (외교 OR 정상회담 OR 미사일 OR 관세 OR 선거) when:3d", lang: "ko" },
  { q: "(일본 총리 OR 일본 정부 OR 한일) (외교 OR 선거 OR 방위 OR 관세) when:3d", lang: "ko" },
  { q: "(유럽 OR EU OR 나토) (제재 OR 관세 OR 선거 OR 우크라이나) when:3d", lang: "ko" },
  { q: "(브라질 OR 멕시코 OR 아르헨티나 OR 베네수엘라 OR 남미) (대선 OR 관세 OR 정부 OR 시위) when:3d", lang: "ko" },
  { q: "(중동 OR 이란 OR 이스라엘 OR 러시아 OR 우크라이나 OR 홍해) (공격 OR 휴전 OR 제재 OR 협상) when:3d", lang: "ko" },
];
const MAX_PER_WORLD_FEED = 10;

// day(YYYY-MM-DD)를 주면 그날만 검색한다 (백필: 검색마다 최신 몇 건만 오므로 날짜를 나눠야 지난날 기사가 채워진다).
export async function fetchWorldNews(since: Date, day?: string): Promise<RawArticle[]> {
  const next = day && new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const articles: RawArticle[] = [];
  for (const { q, lang } of WORLD_QUERIES) {
    try {
      articles.push(...(await fetchFeed(day ? q.replace("when:3d", `after:${day} before:${next}`) : q, lang, MAX_PER_WORLD_FEED)));
    } catch (e) {
      console.error(`[world-news] ${q}:`, e instanceof Error ? e.message : e);
    }
  }
  return dedupeSince(articles, since);
}

// 기업 수집과 동시에 돌기 때문에 검색 9개를 한꺼번에 보내지 않고 차례로 보낸다 (429 방지).
export async function fetchMacroNews(since: Date): Promise<RawArticle[]> {
  const articles: RawArticle[] = [];
  for (const { q, lang } of MACRO_QUERIES) {
    try {
      articles.push(...(await fetchFeed(q, lang, MAX_PER_MACRO_FEED)));
    } catch (e) {
      console.error(`[macro-news] ${q}:`, e instanceof Error ? e.message : e);
    }
  }
  return dedupeSince(articles, since);
}
