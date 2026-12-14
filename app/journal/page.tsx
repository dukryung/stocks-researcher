import Link from "next/link";
import AnalysisView from "@/components/AnalysisView";
import JournalCalendar from "@/components/JournalCalendar";
import JournalEditor from "@/components/JournalEditor";
import StanceChart from "@/components/StanceChart";
import { Section, SectionHeader } from "@/components/ui";
import { formatLongDate, todayKst } from "@/lib/format";
import { STANCE_LABEL, compareStance, getEntry, hashBody, listEntries } from "@/lib/journal";
import { MACRO_MOOD_LABEL } from "@/lib/macro";

export const dynamic = "force-dynamic";

const SCORE = { risk_on: 1, neutral: 0, risk_off: -1 } as const;
const VERDICT_TEXT = { same: "일치", opposite: "불일치", mixed: "일부 다름", none: "" } as const;

export default async function JournalPage({ searchParams }: PageProps<"/journal">) {
  const today = todayKst();
  const sp = await searchParams;
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const [{ entry, analysis }, entries] = await Promise.all([getEntry(today), listEntries()]);
  const stancePoints = entries
    .filter((e) => e.stance)
    .map((e) => ({ date: e.date, me: SCORE[e.stance!], market: e.mood ? SCORE[e.mood] : null }))
    .reverse();

  return (
    <>
      <Section>
        <SectionHeader
          eyebrow={formatLongDate(today)}
          title="투자 일기."
          description="오늘의 생각을 자유롭게 적고, 원할 때 '정리하기'를 누르면 AI가 생각의 흐름을 그림으로 정리하고 그날 시황과 비교해 드립니다."
        />
        {/* key: 페이지를 연 채 자정을 넘기면 입력창을 새로 그려, 어제 본문이 오늘 날짜로 저장되지 않게 한다 */}
        <JournalEditor
          key={today}
          date={today}
          dateLabel="오늘"
          initialBody={entry?.body ?? ""}
          saved={!!entry}
          analysis={analysis?.status ?? "none"}
          stale={!!analysis && !!entry && analysis.body_hash !== hashBody(entry.body)}
        />
        <AnalysisView date={today} entry={entry} analysis={analysis} />
      </Section>

      <Section alt>
        <SectionHeader eyebrow={`일기 ${entries.length}편`} title="쌓인 생각." />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="rounded-[28px] bg-surface p-6 sm:p-8">
            <JournalCalendar month={month} today={today} entries={entries} />
          </div>
          <div className="flex flex-col gap-3 rounded-[28px] bg-surface p-6 sm:p-8">
            <h3 className="text-[17px] font-semibold tracking-[-0.02em]">나 vs 시장</h3>
            <StanceChart points={stancePoints} />
          </div>
        </div>

        {entries.length > 0 && (
          <ul className="rounded-[28px] bg-surface px-2 py-2">
            {entries.map((e) => {
              const v = e.stance ? compareStance(e.stance, e.mood) : "none";
              return (
                <li key={e.date} className="border-b border-line last:border-b-0">
                  <Link href={`/journal/${e.date}`} className="group flex flex-col gap-1.5 rounded-[20px] px-6 py-5 hover:bg-alt">
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold group-hover:text-accent">{formatLongDate(e.date)}</span>
                      {e.stance && (
                        <span className="rounded-full bg-alt px-2.5 py-0.5 text-xs font-semibold">
                          내 전망 {STANCE_LABEL[e.stance]}
                          {e.mood && ` · 시장 ${MACRO_MOOD_LABEL[e.mood]}`}
                          {VERDICT_TEXT[v] && ` · ${VERDICT_TEXT[v]}`}
                        </span>
                      )}
                      {e.status === "pending" && <span className="text-xs text-ink-3">정리 중</span>}
                      {!e.status && <span className="text-xs text-ink-3">정리 전</span>}
                      {e.stale && <span className="text-xs text-eyebrow">정리 후 수정됨</span>}
                    </span>
                    <span className="line-clamp-2 text-[15px] leading-[1.55] text-ink-2">{e.summary ?? e.body}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
