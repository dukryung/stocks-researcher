import { redirect } from "next/navigation";
import { CHART_IDS } from "@/lib/chart-shared";

// 메뉴 '차트' → 첫 종목 차트
export default function ChartIndex() {
  redirect(`/chart/${CHART_IDS[0]}`);
}
