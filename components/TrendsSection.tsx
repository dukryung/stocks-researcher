import TrendPanels from "./TrendPanels";
import { SectionHeader } from "./ui";
import { fetchCombinedTrend } from "@/lib/econ";

// 올해의 흐름: 시간축을 공유하는 창 5개 (FRED, 6시간 캐시). 메인에서 스트리밍된다.
export default async function TrendsSection() {
  return <TrendPanels trend={await fetchCombinedTrend()} />;
}

export function TrendsHeader() {
  return (
    <SectionHeader
      eyebrow="2026년 1월부터 지금까지"
      title="올해의 흐름."
      description="금리·물가·고용, 실업수당 청구, 나스닥 100·S&P 500, 유가를 같은 시간축 위에서. 한 창을 움직이면 모든 창이 함께 움직입니다."
    />
  );
}

export function TrendsSkeleton() {
  return (
    <div className="flex min-h-[1340px] flex-col gap-2 rounded-[28px] bg-surface p-10" aria-busy="true">
      <p className="text-sm text-ink-3">지표를 불러오는 중…</p>
    </div>
  );
}
