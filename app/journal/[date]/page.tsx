import Link from "next/link";
import { notFound } from "next/navigation";
import AnalysisView from "@/components/AnalysisView";
import JournalEditor from "@/components/JournalEditor";
import { Section } from "@/components/ui";
import { formatLongDate, todayKst } from "@/lib/format";
import { getEntry, hashBody, isDate } from "@/lib/journal";

export const dynamic = "force-dynamic";

export default async function JournalDayPage({ params }: PageProps<"/journal/[date]">) {
  const { date } = await params;
  // 미래 날짜 일기는 받지 않는다
  if (!isDate(date) || date > todayKst()) notFound();
  const { entry, analysis } = await getEntry(date);

  return (
    <Section>
      <div className="flex flex-col gap-3">
        <Link href="/journal" className="text-[15px] text-accent hover:underline">
          ‹ 투자 일기
        </Link>
        <h1 className="text-[clamp(36px,4.8vw,56px)] leading-[1.07] font-bold tracking-[-0.03em]">{formatLongDate(date)}.</h1>
      </div>
      <JournalEditor
        key={date}
        date={date}
        dateLabel={formatLongDate(date)}
        initialBody={entry?.body ?? ""}
        saved={!!entry}
        analysis={analysis?.status ?? "none"}
        stale={!!analysis && !!entry && analysis.body_hash !== hashBody(entry.body)}
      />
      <AnalysisView date={date} entry={entry} analysis={analysis} />
    </Section>
  );
}
