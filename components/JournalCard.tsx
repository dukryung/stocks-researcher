import Link from "next/link";
import { SectionHeader } from "./ui";
import { formatLongDate, todayKst } from "@/lib/format";
import { STANCE_LABEL, compareStance, getEntry, hashBody, marketContext } from "@/lib/journal";
import { MACRO_MOOD_LABEL } from "@/lib/macro";

const VERDICT_TEXT = { same: "시황과 일치", opposite: "시황과 불일치", mixed: "시황과 일부 다름", none: "" } as const;

// 메인 맨 아래: 오늘 일기가 없으면 쓰기 안내, 있으면 AI 정리 요약과 나 vs 시장.
export default async function JournalCard() {
  const today = todayKst();
  const { entry, analysis } = await getEntry(today);
  const result = analysis?.status === "done" ? analysis.result : null;
  const ctx = result ? await marketContext(today) : null;
  const verdict = result ? compareStance(result.stance, ctx?.macro?.mood) : "none";

  return (
    <>
      <SectionHeader eyebrow={formatLongDate(today)} title="오늘의 투자 일기." />
      {!entry ? (
        <Link
          href="/journal"
          className="group flex flex-col gap-2 rounded-[28px] bg-alt p-8 transition-colors hover:bg-line sm:p-10"
        >
          <span className="text-[21px] font-semibold tracking-[-0.02em]">오늘 생각 정리하기 ›</span>
          <span className="text-[15px] text-ink-2">
            오늘 본 시장과 내 생각을 자유롭게 적어 두면, 원할 때 AI가 정리하고 그날 시황과 비교해 드립니다.
          </span>
        </Link>
      ) : (
        <Link href="/journal" className="group flex flex-col gap-3 rounded-[28px] bg-alt p-8 transition-colors hover:bg-line sm:p-10">
          {result ? (
            <>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span className="rounded-full bg-surface px-3 py-1 font-semibold">내 전망 {STANCE_LABEL[result.stance]}</span>
                {ctx?.macro && <span className="rounded-full bg-surface px-3 py-1 font-semibold">시장 {MACRO_MOOD_LABEL[ctx.macro.mood]}</span>}
                {VERDICT_TEXT[verdict] && <span className="text-ink-2">{VERDICT_TEXT[verdict]}</span>}
                {hashBody(entry.body) !== analysis!.body_hash && <span className="text-eyebrow">정리 후 수정됨</span>}
              </span>
              <span className="text-[19px] leading-[1.5] font-semibold">{result.summary}</span>
            </>
          ) : (
            <span className="line-clamp-3 text-[17px] leading-[1.6] text-ink-2">{entry.body}</span>
          )}
          <span className="text-[15px] text-accent group-hover:underline">
            {result ? "정리 보기 ›" : analysis?.status === "pending" ? "정리 중… ›" : "일기 열고 정리하기 ›"}
          </span>
        </Link>
      )}
    </>
  );
}
