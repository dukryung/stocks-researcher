import Link from "next/link";
import { STANCE_LABEL, type EntrySummary } from "@/lib/journal";

// 한 달 달력: 일기를 쓴 날은 눌러서 그 일기로, 정리된 날은 AI 가 읽은 전망 색 점.
const DOT: Record<string, string> = { risk_on: "bg-mood-on", neutral: "bg-mood-neutral", risk_off: "bg-mood-off" };
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default function JournalCalendar({ month, today, entries }: { month: string; today: string; entries: EntrySummary[] }) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const cells: (string | null)[] = [
    ...Array.from({ length: first.getUTCDay() }, () => null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  const written = entries.filter((e) => e.date.startsWith(month)).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Link href={`/journal?month=${shiftMonth(month, -1)}`} className="min-h-9 px-2 text-sm text-accent hover:underline" aria-label="이전 달">
          ‹ 이전
        </Link>
        <p className="text-[17px] font-semibold">
          {y}년 {m}월 <span className="text-sm font-normal text-ink-3">{written}일 기록</span>
        </p>
        <Link href={`/journal?month=${shiftMonth(month, 1)}`} className="min-h-9 px-2 text-sm text-accent hover:underline" aria-label="다음 달">
          다음 ›
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEK.map((w) => (
          <span key={w} className="py-1 text-xs text-ink-3">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const e = byDate.get(d);
          const day = Number(d.slice(8));
          const isToday = d === today;
          const inner = (
            <>
              <span className={isToday ? "font-bold text-accent" : ""}>{day}</span>
              <span
                className={`mx-auto mt-1 block h-1.5 w-1.5 rounded-full ${e ? (e.stance ? DOT[e.stance] : "bg-ink-3") : "bg-transparent"}`}
                aria-hidden
              />
            </>
          );
          return e ? (
            <Link
              key={d}
              href={`/journal/${d}`}
              className="rounded-[10px] bg-alt py-2 text-sm hover:bg-line"
              aria-label={`${m}월 ${day}일 일기${e.stance ? ` · ${STANCE_LABEL[e.stance]}` : ""}`}
            >
              {inner}
            </Link>
          ) : (
            <span key={d} className="py-2 text-sm text-ink-3">
              {inner}
            </span>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-3 text-xs text-ink-3">
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-mood-on" /> 낙관</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-mood-neutral" /> 중립</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-mood-off" /> 비관</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-ink-3" /> 정리 전</span>
      </p>
    </div>
  );
}
