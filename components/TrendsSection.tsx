import TrendChart from "./TrendChart";
import { SectionHeader } from "./ui";
import { fetchTrendCharts } from "@/lib/econ";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))] gap-4";

// 올해의 흐름: 물가·고용·금리·나스닥·S&P 500 (FRED, 6시간 캐시). 메인에서 스트리밍된다.
export default async function TrendsSection() {
  const charts = await fetchTrendCharts();
  return (
    <div className={GRID}>
      {charts.map((c) => (
        <TrendChart key={c.id} chart={c} />
      ))}
    </div>
  );
}

export function TrendsHeader() {
  return <SectionHeader eyebrow="2026년 1월부터 지금까지" title="올해의 흐름." />;
}

export function TrendsSkeleton() {
  const titles = ["물가 상승률", "금리", "실업률", "비농업 고용 증감", "나스닥 종합", "S&P 500"];
  return (
    <div className={GRID} aria-busy="true">
      {titles.map((t) => (
        <div key={t} className="flex min-h-[380px] flex-col gap-2 rounded-[28px] bg-surface p-6 sm:p-8">
          <h3 className="text-[21px] font-semibold tracking-[-0.02em]">{t}</h3>
          <p className="text-sm text-ink-3">불러오는 중…</p>
        </div>
      ))}
    </div>
  );
}
