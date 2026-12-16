// 차트 종목 검색과, 차트 주소(id)를 종목으로 바꾸기.
// - 관심 기업은 그 id(예: nvidia), 그 밖의 종목은 네이버 코드(예: TSLA.O, 005930)를 차트 id 로 쓴다.
// - 검색·코드 확인은 네이버 증권 자동완성(ac.stock.naver.com)을 쓴다. 미국·한국 주식(ETF 포함)만.

import { COMPANIES, COMPANY_BY_ID, type Company } from "./companies";
import { getJson, withRetry } from "./http";

export interface SymbolHit {
  id: string; // 차트 주소에 쓰는 id
  name: string;
  ticker: string;
  exchange: string; // NASDAQ, NYSE, KOSPI ...
  nation: "미국" | "한국";
  tracked: boolean; // 관심 기업
}

interface AcItem {
  code: string;
  name: string;
  typeCode: string;
  reutersCode: string;
  nationCode: string | null;
  category: string;
}

// 해외: 티커.거래소 (TSLA.O, ORCL.K) · 국내: 6자리 코드 (005930, ETF 0162Z0). 네이버 주소에 그대로 들어가므로 엄격히 거른다.
const SYMBOL_ID = /^(?:[A-Z0-9]{1,10}\.[A-Z]{1,2}|[0-9A-Z]{6})$/;
const NATION: Record<string, SymbolHit["nation"]> = { USA: "미국", KOR: "한국" };

const chartable = (c: Company) => c.quote.source !== "sina"; // 캔들은 네이버 종목만
const trackedByCode = (code: string) => COMPANIES.find((c) => chartable(c) && c.quote.code === code);

async function autocomplete(q: string): Promise<AcItem[]> {
  const d = await withRetry(() => getJson(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(q)}&target=stock`));
  return Array.isArray(d?.items) ? d.items : [];
}

function toHit(i: AcItem): SymbolHit | null {
  const nation = i.nationCode ? NATION[i.nationCode] : undefined;
  if (i.category !== "stock" || !nation || !SYMBOL_ID.test(i.reutersCode)) return null;
  const t = trackedByCode(i.reutersCode);
  return { id: t?.id ?? i.reutersCode, name: t?.nameKo ?? i.name, ticker: i.code, exchange: i.typeCode, nation, tracked: !!t };
}

export function companyHit(c: Company): SymbolHit {
  return {
    id: c.id,
    name: c.nameKo,
    ticker: c.ticker,
    exchange: c.market,
    nation: c.quote.source === "naver_kr" ? "한국" : "미국",
    tracked: COMPANY_BY_ID.has(c.id),
  };
}

// 관심 기업 중 이름·티커가 맞는 것을 먼저, 그다음 네이버 검색 결과. 최대 12개.
export async function searchSymbols(query: string): Promise<SymbolHit[]> {
  const q = query.trim();
  if (!q || q.length > 40) return [];
  const lower = q.toLowerCase();
  const local = COMPANIES.filter(
    (c) => chartable(c) && [c.nameKo, c.ticker, c.newsEn.replace(/[()"]/g, "")].some((s) => s.toLowerCase().includes(lower)),
  ).map(companyHit);
  let remote: SymbolHit[] = [];
  try {
    remote = (await autocomplete(q)).map(toHit).filter((h): h is SymbolHit => !!h);
  } catch (e) {
    console.error("[symbols] search:", e);
  }
  const seen = new Set<string>();
  return [...local, ...remote].filter((h) => !seen.has(h.id) && seen.add(h.id)).slice(0, 12);
}

// 차트 id → 종목. 관심 기업 id, 관심 기업의 네이버 코드(→ 그 기업), 그 밖의 네이버 코드 순. 없으면 null.
const resolved = new Map<string, { company: Company | null; at: number }>();
const DAY = 86_400_000;

export async function resolveChartCompany(id: string): Promise<Company | null> {
  const tracked = COMPANY_BY_ID.get(id);
  if (tracked) return chartable(tracked) ? tracked : null;
  if (!SYMBOL_ID.test(id)) return null;
  const byCode = trackedByCode(id);
  if (byCode) return byCode;
  const hit = resolved.get(id);
  if (hit && Date.now() - hit.at < DAY) return hit.company;

  const item = (await autocomplete(id.split(".")[0])).find((i) => i.reutersCode === id && toHit(i));
  const company: Company | null = item
    ? {
        id,
        nameKo: item.name,
        ticker: item.code,
        market: item.typeCode,
        quote: { source: item.nationCode === "KOR" ? "naver_kr" : "naver_world", code: id },
        newsEn: "",
        newsKo: "",
        executives: [],
      }
    : null;
  // 못 찾은 결과는 10분만 기억 (네이버가 잠깐 빈 목록을 줘도 하루 동안 404 가 되지 않게)
  resolved.set(id, { company, at: company ? Date.now() : Date.now() - DAY + 10 * 60_000 });
  return company;
}
