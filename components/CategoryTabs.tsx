"use client";

import { useState } from "react";
import ArticleRow, { type ArticleView } from "./ArticleRow";

const INITIAL_COUNT = 5;

export interface CategoryGroup {
  id: string;
  label: string;
  articles: ArticleView[];
}

// showCompany: 기업 페이지처럼 한 기업 기사만 보일 때는 기업명 칩을 뺀다.
export default function CategoryTabs({ groups, showCompany = true }: { groups: CategoryGroup[]; showCompany?: boolean }) {
  // 기사가 있는 첫 카테고리를 먼저 연다.
  const [active, setActive] = useState(() => (groups.find((g) => g.articles.length > 0) ?? groups[0]).id);
  const [expanded, setExpanded] = useState(false);
  const group = groups.find((g) => g.id === active) ?? groups[0];
  const shown = expanded ? group.articles : group.articles.slice(0, INITIAL_COUNT);

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="카테고리" className="flex flex-wrap gap-1 self-start rounded-full bg-line p-1">
        {groups.map((g) => {
          const on = g.id === active;
          return (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setActive(g.id);
                setExpanded(false);
              }}
              className={`min-h-10 rounded-full px-5 text-sm transition-colors ${
                on ? "bg-surface font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-2 hover:text-ink"
              }`}
            >
              {g.label} <span className="text-ink-3">{g.articles.length}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="rounded-[28px] bg-surface px-6 py-2 sm:px-10">
        {shown.length === 0 ? (
          <p className="py-8 text-ink-3">새 소식이 없습니다.</p>
        ) : (
          shown.map((a) => <ArticleRow key={a.id} article={a} showCompany={showCompany} />)
        )}
        {group.articles.length > INITIAL_COUNT && (
          <div className="py-4">
            <button type="button" onClick={() => setExpanded((v) => !v)} className="text-[15px] text-accent hover:underline">
              {expanded ? "접기" : `전체 ${group.articles.length}건 보기 ›`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
