import CombinedTrendChart from "./CombinedTrendChart";
import { SectionHeader } from "./ui";
import { fetchCombinedTrend } from "@/lib/econ";

// 올해의 흐름: 금리·물가·고용·주가를 한 그래프로 (FRED, 6시간 캐시). 메인에서 스트리밍된다.
export default async function TrendsSection() {
  return <CombinedTrendChart trend={await fetchCombinedTrend()} />;
}

export function TrendsHeader() {
  return (
    <SectionHeader
      eyebrow="2026년 1월부터 지금까지"
      title="올해의 흐름."
      description="금리·물가·고용·주가를 한 그래프에. 단위가 달라 모두 % 로 맞췄습니다."
    />
  );
}

export function TrendsSkeleton() {
  return (
    <div className="flex min-h-[640px] flex-col gap-2 rounded-[28px] bg-surface p-10" aria-busy="true">
      <p className="text-sm text-ink-3">지표를 불러오는 중…</p>
    </div>
  );
}
