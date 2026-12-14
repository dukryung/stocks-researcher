import Link from "next/link";
import { notFound } from "next/navigation";
import BriefingView from "@/components/BriefingView";
import MacroIndicatorGrid from "@/components/MacroIndicatorGrid";
import MacroSection from "@/components/MacroSection";
import { Section } from "@/components/ui";
import { formatLongDate } from "@/lib/format";
import { getBriefing, getBriefingArticles, getMacroArticles } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function BriefingPage({ params }: PageProps<"/briefings/[date]">) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const briefing = await getBriefing(date);
  if (!briefing) notFound();
  const [articles, macroArticles] = await Promise.all([getBriefingArticles(date), getMacroArticles(date, 6)]);

  return (
    <>
      <section className="bg-bg px-6 pt-16 pb-4">
        <div className="mx-auto flex max-w-[1024px] flex-col gap-3">
          <Link href="/briefings" className="text-[15px] text-accent hover:underline">
            ‹ 지난 브리핑
          </Link>
          <h1 className="text-[clamp(40px,5.6vw,64px)] leading-[1.05] font-bold tracking-[-0.03em]">
            {formatLongDate(date)}.
          </h1>
        </div>
      </section>
      {briefing.macro && (
        <Section>
          <MacroSection
            summary={briefing.macro}
            articles={macroArticles}
            generatedAt={briefing.created_at}
            indicatorsNote="브리핑을 만든 시점의 지표"
            indicators={<MacroIndicatorGrid values={briefing.macro.indicators} missingLabel="기록 없음" />}
          />
        </Section>
      )}
      <Section alt>
        <BriefingView briefing={briefing} articles={articles} title="그날의 핵심." />
      </Section>
    </>
  );
}
