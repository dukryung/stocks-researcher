"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestAnalysis, saveJournal } from "@/app/journal/actions";

// 자유 서술 일기 한 편. 저장과 "정리하기"(AI 정리)는 따로: 정리는 버튼을 눌렀을 때만 한다.

type AnalysisState = "none" | "pending" | "done" | "error";

export default function JournalEditor({
  date,
  dateLabel,
  initialBody,
  saved,
  analysis,
  stale,
}: {
  date: string;
  dateLabel: string;
  initialBody: string;
  saved: boolean; // DB 에 저장된 일기가 있는지
  analysis: AnalysisState;
  stale: boolean; // 정리한 뒤 일기를 고쳤는지
}) {
  const router = useRouter();
  const [body, setBody] = useState(initialBody);
  const [base, setBase] = useState(initialBody);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = body.trim() !== base.trim();

  // 정리 상태가 바뀌면(정리 중 → 완료·실패) '정리하고 있습니다' 같은 지난 안내를 지운다.
  const [lastAnalysis, setLastAnalysis] = useState(analysis);
  if (analysis !== lastAnalysis) {
    setLastAnalysis(analysis);
    if (analysis !== "pending") setMessage(null);
  }

  // 저장하지 않은 내용이 있으면 페이지를 떠날 때 경고한다.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function save() {
    startTransition(async () => {
      const r = await saveJournal(date, body);
      if (!r.ok) return setMessage({ tone: "error", text: r.error });
      setBase(body.trim());
      setBody(body.trim());
      setMessage({ tone: "ok", text: "저장했습니다. 정리가 필요하면 '정리하기'를 누르세요." });
      router.refresh();
    });
  }

  function analyze() {
    startTransition(async () => {
      const r = await requestAnalysis(date);
      if (!r.ok) return setMessage({ tone: "error", text: r.error });
      setMessage({ tone: "ok", text: "AI가 정리하고 있습니다. 30초~1분쯤 걸립니다." });
      router.refresh();
    });
  }

  const canAnalyze = saved && !dirty && analysis !== "pending" && !pending;
  const analyzeLabel = analysis === "pending" ? "정리 중…" : analysis === "done" ? "다시 정리하기" : "정리하기";

  return (
    <section className="flex flex-col gap-4 rounded-[28px] bg-surface p-6 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[21px] font-semibold tracking-[-0.02em]">{dateLabel}의 투자 일기</h2>
        <span className="text-xs text-ink-3 tabular-nums">{body.trim().length.toLocaleString()}자</span>
      </div>
      <label htmlFor={`journal-${date}`} className="sr-only">
        일기 본문
      </label>
      <textarea
        id={`journal-${date}`}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          setMessage(null);
        }}
        rows={Math.max(8, body.split("\n").length + 1)}
        placeholder={"오늘 시장을 보며 든 생각을 자유롭게 적어 보세요.\n예: 본 뉴스, 관심 종목, 매매 계획, 지키거나 어긴 원칙…"}
        // field-sizing: 지원 브라우저에서는 내용 길이만큼 자동으로 늘어난다 (그 밖은 rows 기준)
        className="min-h-[220px] w-full resize-y rounded-[18px] border border-transparent bg-alt px-5 py-4 text-[17px] leading-[1.7] [field-sizing:content] placeholder:text-ink-3 focus:border-accent-fill focus:outline-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" role="status">
          {message ? (
            <span className={message.tone === "error" ? "text-up" : "text-ink-2"}>{message.text}</span>
          ) : dirty ? (
            <span className="text-ink-2">저장하지 않은 내용이 있습니다</span>
          ) : stale && analysis === "done" ? (
            <span className="text-ink-2">정리한 뒤 일기가 바뀌었습니다</span>
          ) : null}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={save}
            disabled={!dirty || !body.trim() || pending}
            className="min-h-11 rounded-full bg-alt px-6 text-[17px] text-ink hover:bg-line disabled:opacity-40"
          >
            저장
          </button>
          <button
            type="button"
            onClick={analyze}
            disabled={!canAnalyze}
            title={dirty ? "먼저 저장해 주세요" : undefined}
            className="min-h-11 rounded-full bg-accent-fill px-6 text-[17px] text-white hover:opacity-90 disabled:opacity-40"
          >
            {analyzeLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
