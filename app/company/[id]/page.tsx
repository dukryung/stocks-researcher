import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { toArticleView } from "@/components/ArticleRow";
import CategoryTabs from "@/components/CategoryTabs";
import PriceChart from "@/components/PriceChart";
import { Section, SectionHeader } from "@/components/ui";
import { CATEGORY_LABEL, VISIBLE_CATEGORIES } from "@/lib/categories";
import { CHART_CONFIG } from "@/lib/chart-shared";
import { COMPANY_BY_ID, type Company } from "@/lib/companies";
import { changeClass, formatAsOf, formatPct, formatPrice } from "@/lib/format";
import { getCompanyArticles } from "@/lib/queries";
import { fetchAllQuotes, fetchHistory, type PricePoint } from "@/lib/quotes";

export const dynamic = "force-dynamic";

// 시세·차트는 외부 API 라 느릴 수 있어 따로 스트리밍한다.
async function QuoteAndChart({ company }: { company: Company }) {
  const [quotes, history] = await Promise.all([
    fetchAllQuotes(),
    fetchHistory(company).catch((e): PricePoint[] => {
      console.error(`[history] ${company.id}:`, e);
      return [];
    }),
  ]);
  const q = quotes[company.id];
  return (
    <>
      {q ? (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums">
          <span className="text-[clamp(36px,4.4vw,56px)] leading-none font-bold tracking-[-0.03em]">
            {formatPrice(q.price, q.currency)}
          </span>
          <span className={`text-[21px] font-semibold ${changeClass(q.changePct)}`}>{formatPct(q.changePct)}</span>
          <span className="text-sm text-ink-3">
            {formatAsOf(q.asOf)} 현지{q.stale && " · 지연"}
          </span>
        </div>
      ) : (
        <p className="text-ink-3">시세를 불러오지 못했습니다.</p>
      )}
      <div className="rounded-[28px] bg-alt p-6 sm:p-8">
        <PriceChart data={history} currency={q?.currency ?? "USD"} />
      </div>
    </>
  );
}

export default async function CompanyPage({ params }: PageProps<"/company/[id]">) {
  const { id } = await params;
  const company = COMPANY_BY_ID.get(id);
  if (!company) notFound();

  const articles = await getCompanyArticles(id);
  const groups = VISIBLE_CATEGORIES.map((cat) => ({
    id: cat,
    label: CATEGORY_LABEL[cat],
    articles: articles.filter((a) => a.category === cat).map(toArticleView),
  }));

  return (
    <>
      <Section>
        <div className="flex flex-col gap-3">
          <Link href="/#prices" className="text-[15px] text-accent hover:underline">
            ‹ 주가
          </Link>
          <p className="text-[17px] font-semibold text-ink-3">
            {company.ticker} · {company.market}
            {company.executives.length > 0 && ` · ${company.executives.map((e) => e.ko).join(", ")}`}
          </p>
          <h1 className="text-[clamp(40px,5.6vw,72px)] leading-[1.05] font-bold tracking-[-0.03em]">{company.nameKo}.</h1>
          {company.id in CHART_CONFIG && (
            <Link href={`/chart/${company.id}`} className="self-start text-[17px] text-accent hover:underline">
              캔들 차트 열기 — 직접 그리기 · AI 작도 ›
            </Link>
          )}
        </div>
        <Suspense
          fallback={<div className="min-h-[380px] rounded-[28px] bg-alt p-8 text-sm text-ink-3">시세와 차트를 불러오는 중…</div>}
        >
          <QuoteAndChart company={company} />
        </Suspense>
      </Section>

      <Section alt>
        <SectionHeader eyebrow={`기사 ${articles.length}건`} title="최근 30일 소식." />
        {articles.length === 0 ? (
          <p className="rounded-[28px] bg-surface p-10 text-[17px] text-ink-2">수집된 소식이 없습니다.</p>
        ) : (
          <CategoryTabs groups={groups} showCompany={false} />
        )}
      </Section>
    </>
  );
}
