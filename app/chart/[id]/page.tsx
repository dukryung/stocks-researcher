import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ChartTabs from "@/components/chart/ChartTabs";
import SymbolSearch from "@/components/chart/SymbolSearch";
import TradingChart from "@/components/chart/TradingChart";
import { Section } from "@/components/ui";
import { adoptCodeData, getSettings, journalMarks, listDrawings } from "@/lib/chart";
import { CHART_CONFIG, CHART_IDS } from "@/lib/chart-shared";
import { COMPANY_BY_ID } from "@/lib/companies";
import { changeClass, formatAsOf, formatPct, formatPrice } from "@/lib/format";
import { fetchCandles, fetchQuote, type Candle } from "@/lib/quotes";
import { companyHit, resolveChartCompany } from "@/lib/symbols";

export const dynamic = "force-dynamic";

export default async function ChartPage({ params }: PageProps<"/chart/[id]">) {
  const { id: raw } = await params;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    notFound(); // 잘못된 % 인코딩
  }
  // 관심 기업 id, 관심 기업의 네이버 코드, 검색으로 고른 네이버 코드(TSLA.O, 005930)
  const company = await resolveChartCompany(id).catch(() => null);
  if (!company) notFound();
  // 관심 기업은 코드로 들어와도 기업 id 주소로 (그림이 한곳에 쌓이게)
  if (company.id !== id) redirect(`/chart/${company.id}`);
  const tracked = COMPANY_BY_ID.has(company.id);
  if (tracked) await adoptCodeData(company);

  const [candles, quote, drawings, settings, marks] = await Promise.all([
    fetchCandles(company).catch((e): Candle[] => {
      console.error(`[chart] candles ${id}:`, e);
      return [];
    }),
    fetchQuote(company).catch(() => null),
    listDrawings(company.id),
    getSettings(company.id),
    journalMarks(company),
  ]);
  const currency = quote?.currency ?? (company.quote.source === "naver_kr" ? "KRW" : "USD");
  const config = CHART_CONFIG[company.id];

  return (
    <Section>
      <div className="flex flex-col gap-3">
        <SymbolSearch current={companyHit(company)} />
        {/* 즐겨찾기 탭 + 검색으로 연 종목은 끝에 임시 탭 */}
        <ChartTabs
          active={company.id}
          tabs={[
            ...CHART_IDS.flatMap((cid) => {
              const c = COMPANY_BY_ID.get(cid);
              return c ? [{ id: cid, name: c.nameKo, ticker: c.ticker }] : [];
            }),
            ...(CHART_IDS.includes(company.id) ? [] : [{ id: company.id, name: company.nameKo, ticker: company.ticker }]),
          ]}
        />
        {tracked && (
          <Link href={`/company/${company.id}`} className="text-[15px] text-accent hover:underline">
            ‹ {company.nameKo} 소식
          </Link>
        )}
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-[clamp(32px,4.4vw,48px)] leading-[1.1] font-bold tracking-[-0.03em]">
            {company.nameKo} <span className="text-ink-3">{company.ticker}</span>
          </h1>
          {quote && (
            <span className="flex items-baseline gap-3 tabular-nums">
              <span className="text-[28px] font-semibold">{formatPrice(quote.price, quote.currency)}</span>
              <span className={`text-[19px] font-semibold ${changeClass(quote.changePct)}`}>{formatPct(quote.changePct)}</span>
              <span className="text-sm text-ink-3">
                {formatAsOf(quote.asOf)} 현지{quote.stale && " · 지연"}
              </span>
            </span>
          )}
        </div>
        <p className="text-sm text-ink-3">
          {company.market} · 일봉 {candles.length}개{!tracked && " · 검색으로 연 종목"}
          {config?.ipoDate && ` · ${config.ipoDate} 상장`} · 차트: TradingView Lightweight Charts · 시세: 네이버 증권
        </p>
      </div>
      {candles.length === 0 ? (
        <p className="rounded-[28px] bg-surface p-8 text-ink-2">일봉을 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.</p>
      ) : (
        <TradingChart
          key={company.id}
          companyId={company.id}
          currency={currency}
          initialCandles={candles}
          initialDrawings={drawings}
          initialSettings={settings}
          ipoPrice={config?.ipoPrice}
          marks={marks}
        />
      )}
    </Section>
  );
}
