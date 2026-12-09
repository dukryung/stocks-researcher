import type { ReactNode } from "react";
import { SectionHeader } from "./ui";
import { formatKst } from "@/lib/format";
import { MACRO_CATEGORY_LABEL, MACRO_MOOD_LABEL, type MacroMood, type MacroSummary } from "@/lib/macro";
import type { MacroArticle } from "@/lib/queries";

const MOOD_TEXT: Record<MacroMood, string> = {
  risk_on: "text-mood-on",
  neutral: "text-mood-neutral",
  risk_off: "text-mood-off",
};

// indicators 는 메인에선 실시간 지표(스트리밍), 지난 브리핑에선 브리핑 시점 스냅샷이 들어온다.
// 연회색 섹션 안에 놓인다.
export default function MacroSection({
  summary,
  articles,
  generatedAt,
  indicators,
  indicatorsNote,
}: {
  summary: MacroSummary | null;
  articles: MacroArticle[];
  generatedAt: Date | null;
  indicators: ReactNode;
  indicatorsNote: string;
}) {
  return (
    <>
      <SectionHeader
        eyebrow={`오늘의 매크로 시황${generatedAt ? ` · ${formatKst(generatedAt)} 생성` : ""}`}
        title={
          summary ? (
            <>
              시장은 지금, <span className={MOOD_TEXT[summary.mood]}>{MACRO_MOOD_LABEL[summary.mood]}.</span>
            </>
          ) : (
            "오늘의 매크로 시황."
          )
        }
        description={summary ? summary.mood_reason : "아직 매크로 요약이 없습니다. 매일 08:30 수집 때 함께 만들어집니다."}
      />

      <div className="flex flex-col gap-3">
        {indicators}
        <p className="text-xs text-ink-3">{indicatorsNote}</p>
      </div>

      {summary && (
        <div className="flex flex-wrap gap-4">
          <div className="flex min-w-0 flex-[3_1_480px] flex-col gap-6 rounded-[28px] bg-surface p-8 sm:p-10">
            <h3 className="text-2xl font-semibold tracking-[-0.02em]">핵심 이슈</h3>
            <ol className="flex flex-col gap-5">
              {summary.bullets.map((b, i) => (
                <li key={i} className="flex gap-4">
                  <span className="w-[18px] flex-none pt-0.5 text-[15px] font-semibold text-ink-3">{i + 1}</span>
                  <p className="text-[17px] leading-[1.6]">{b}</p>
                </li>
              ))}
            </ol>
            {summary.watch.length > 0 && (
              <div className="rounded-[18px] bg-alt p-5">
                <h4 className="mb-2 text-[15px] font-semibold">주목할 점</h4>
                <ul className="flex flex-col gap-1.5 text-[15px] leading-[1.55] text-ink-2">
                  {summary.watch.map((w, i) => (
                    <li key={i}>– {w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* 그날 매크로 기사 분류가 실패했으면 빈 카드 대신 핵심 이슈가 전체 폭을 쓴다 */}
          {articles.length > 0 && (
            <div className="flex min-w-0 flex-[2_1_320px] flex-col rounded-[28px] bg-surface p-8 sm:p-10">
              <h3 className="mb-3 text-2xl font-semibold tracking-[-0.02em]">주요 매크로 기사</h3>
              {articles.map((a) => (
                <a
                  key={a.id}
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex flex-col gap-1.5 border-t border-line py-3.5"
                >
                  <span className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <span className="rounded-full bg-alt px-2.5 py-0.5 font-semibold text-ink">
                      {MACRO_CATEGORY_LABEL[a.category]}
                    </span>
                    {a.importance >= 3 && <span className="font-semibold text-eyebrow">핵심</span>}
                    <span>
                      {formatKst(a.published_at)} · {a.source ?? "출처 미상"}
                      {a.lang === "en" && " · 영문"}
                    </span>
                  </span>
                  <span className="text-base leading-[1.45] font-semibold group-hover:text-accent">
                    {a.title_ko || a.title}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
