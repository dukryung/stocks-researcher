import Link from "next/link";
import { COMPANY_BY_ID } from "@/lib/companies";
import { formatKst } from "@/lib/format";
import type { Article } from "@/lib/queries";

// 서버·클라이언트 컴포넌트 양쪽에서 쓰는 기사 한 줄의 표시용 데이터 (Date 없이 문자열만)
export interface ArticleView {
  id: number;
  url: string;
  title: string;
  summary: string | null;
  meta: string;
  key: boolean;
  companyId: string;
  companyName: string;
}

export function toArticleView(a: Article): ArticleView {
  return {
    id: a.id,
    url: a.url,
    title: a.title_ko || a.title,
    summary: a.summary_ko,
    meta: `${formatKst(a.published_at)} · ${a.source ?? "출처 미상"}${a.lang === "en" ? " · 영문" : ""}`,
    key: a.importance >= 3,
    companyId: a.company_id,
    companyName: COMPANY_BY_ID.get(a.company_id)?.nameKo ?? a.company_id,
  };
}

export default function ArticleRow({ article, showCompany = true }: { article: ArticleView; showCompany?: boolean }) {
  return (
    <article className="flex flex-col gap-2 border-b border-line py-6 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-3">
        {showCompany && (
          <Link
            href={`/company/${article.companyId}`}
            className="rounded-full bg-alt px-2.5 py-0.5 font-semibold text-ink hover:text-accent"
          >
            {article.companyName}
          </Link>
        )}
        {article.key && <span className="font-semibold text-eyebrow">핵심</span>}
        <span>{article.meta}</span>
      </div>
      <a
        href={article.url}
        target="_blank"
        rel="noreferrer"
        className="text-[19px] leading-[1.4] font-semibold tracking-[-0.015em] hover:text-accent"
      >
        {article.title}
      </a>
      {article.summary && <p className="text-base leading-[1.6] text-ink-2">{article.summary}</p>}
    </article>
  );
}
