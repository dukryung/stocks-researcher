import { Suspense } from "react";
import BriefingView from "@/components/BriefingView";
import JournalCard from "@/components/JournalCard";
import MacroIndicatorGrid, { MacroIndicatorSkeleton } from "@/components/MacroIndicatorGrid";
import MacroSection from "@/components/MacroSection";
import PriceGrid, { PriceGridSkeleton } from "@/components/PriceGrid";
import PrinciplesHero from "@/components/PrinciplesHero";
import TrendsSection, { TrendsHeader, TrendsSkeleton } from "@/components/TrendsSection";
import WorldSection from "@/components/WorldSection";
import { Section, SectionHeader } from "@/components/ui";
import { COMPANIES } from "@/lib/companies";
import { formatBriefingDate, todayKst } from "@/lib/format";
import { fetchMacroIndicators, type MacroValue } from "@/lib/macro";
import { getBriefing, getBriefingArticles, getMacroArticles, getPrinciples, getWorldDay } from "@/lib/queries";
import { fetchAllQuotes } from "@/lib/quotes";

export const dynamic = "force-dynamic";

// 주가·지표 API 가 느릴 때도 원칙·브리핑은 바로 보이도록 시세 영역만 따로 스트리밍한다.
async function LivePriceGrid() {
  return <PriceGrid quotes={await fetchAllQuotes()} />;
}

// 실시간 조회에 실패한 지표는 브리핑 시점 값을 '지연'으로 대신 보여준다.
async function LiveMacroIndicators({ snapshot }: { snapshot: Record<string, MacroValue | null> }) {
  const live = await fetchMacroIndicators();
  const values = Object.fromEntries(
    Object.entries(live).map(([id, v]) => [id, v ?? (snapshot[id] ? { ...snapshot[id], stale: true } : null)]),
  );
  return <MacroIndicatorGrid values={values} />;
}

export default async function Home() {
  const [principles, briefing, world] = await Promise.all([getPrinciples(), getBriefing(), getWorldDay()]);
  const [articles, macroArticles] = briefing
    ? await Promise.all([getBriefingArticles(briefing.date), getMacroArticles(briefing.date, 6)])
    : [[], []];
  const isToday = briefing?.date === todayKst();

  return (
    <>
      <PrinciplesHero principles={principles} />

      <Section id="macro" alt>
        <MacroSection
          summary={briefing?.macro ?? null}
          articles={macroArticles}
          generatedAt={briefing?.macro ? briefing.created_at : null}
          indicatorsNote="지표는 실시간 · 1분 캐시 · 미국 지표는 현지 기준 (이름에 마우스를 올리면 시각) · 출처: 네이버 증권"
          indicators={
            <Suspense fallback={<MacroIndicatorSkeleton />}>
              <LiveMacroIndicators snapshot={briefing?.macro?.indicators ?? {}} />
            </Suspense>
          }
        />
        <div id="world" className="mt-10 flex scroll-mt-14 flex-col gap-10 border-t border-line-strong pt-20">
          <WorldSection day={world} limit={6} />
        </div>
        <div id="trends" className="mt-10 flex scroll-mt-14 flex-col gap-10 border-t border-line-strong pt-20">
          <TrendsHeader />
          <Suspense fallback={<TrendsSkeleton />}>
            <TrendsSection />
          </Suspense>
        </div>
      </Section>

      <Section id="prices">
        <SectionHeader
          eyebrow={`관심 기업 ${COMPANIES.length}곳`}
          title="주가."
          aside={<p className="text-xs text-ink-3">실시간 · 1분 캐시 · 출처: 네이버 증권, Sina 금융</p>}
        />
        <Suspense fallback={<PriceGridSkeleton />}>
          <LivePriceGrid />
        </Suspense>
      </Section>

      <Section id="briefing" alt>
        {!briefing ? (
          <>
            <SectionHeader title="오늘의 핵심." />
            <p className="rounded-[28px] bg-surface p-10 text-[17px] text-ink-2">
              아직 생성된 브리핑이 없습니다. 매일 09:00에 자동으로 수집되며, 지금 바로 만들려면 터미널에서{" "}
              <code className="rounded bg-alt px-1.5">npm run collect</code> 를 실행하세요.
            </p>
          </>
        ) : (
          <>
            {!isToday && (
              <p className="rounded-full bg-accent-soft px-5 py-2.5 text-sm text-accent">
                오늘 브리핑은 아직 만들어지지 않았습니다. 가장 최근 브리핑({formatBriefingDate(briefing.date)})을 보여드립니다.
              </p>
            )}
            <BriefingView briefing={briefing} articles={articles} title={isToday ? "오늘의 핵심." : "최근 핵심."} />
          </>
        )}
      </Section>

      <Section id="journal">
        <JournalCard />
      </Section>
    </>
  );
}
