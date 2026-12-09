import Link from "next/link";
import { toArticleView } from "./ArticleRow";
import CategoryTabs from "./CategoryTabs";
import { SectionHeader } from "./ui";
import { CATEGORY_LABEL, VISIBLE_CATEGORIES } from "@/lib/categories";
import { COMPANIES } from "@/lib/companies";
import { formatKst } from "@/lib/format";
import type { Article, Briefing } from "@/lib/queries";

// 브리핑 본문: 오늘의 핵심(번호 카드) → 카테고리 탭 → 기업별 요약. 연회색 섹션 안에 놓인다.
export default function BriefingView({
  briefing,
  articles,
  title,
}: {
  briefing: Briefing;
  articles: Article[];
  title: string;
}) {
  const bullets = briefing.headline_ko
    .split("\n")
    .map((b) => b.replace(/^[•\-]\s*/, "").trim())
    .filter(Boolean);
  const summaries = COMPANIES.filter((c) => briefing.company_summaries[c.id]);
  const groups = VISIBLE_CATEGORIES.map((cat) => ({
    id: cat,
    label: CATEGORY_LABEL[cat],
    articles: articles.filter((a) => a.category === cat).map(toArticleView),
  }));

  return (
    <>
      <SectionHeader eyebrow={`${formatKst(briefing.created_at)} 생성 · 기사 ${articles.length}건`} title={title} />

      <ol className="flex flex-col gap-4">
        {bullets.map((b, i) => (
          <li key={i} className="flex items-start gap-5 rounded-[22px] bg-surface px-6 py-6 sm:px-8 sm:py-7">
            <span className="w-8 flex-none text-[28px] leading-[1.1] font-bold tracking-[-0.03em] text-faint">{i + 1}</span>
            <p className="text-[19px] leading-[1.55]">{b}</p>
          </li>
        ))}
      </ol>

      <CategoryTabs groups={groups} />

      {summaries.length > 0 && (
        <div className="flex flex-col gap-5">
          <h3 className="text-[28px] font-bold tracking-[-0.025em]">기업별 요약</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-4">
            {summaries.map((c) => (
              <article key={c.id} className="flex flex-col gap-3 rounded-[22px] bg-surface p-8">
                <h4 className="text-[21px] font-semibold tracking-[-0.02em]">{c.nameKo}</h4>
                <p className="text-[15px] leading-[1.65] text-ink-2">{briefing.company_summaries[c.id]}</p>
                <Link href={`/company/${c.id}`} className="mt-auto text-[15px] text-accent hover:underline">
                  기업 페이지 ›
                </Link>
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
