"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// 나 vs 시장: 정리된 일기의 전망(AI 가 본문에서 읽은 것)과 그날 시황 분위기를 같은 척도(비관 −1 · 중립 0 · 낙관 +1)로.
export interface StancePoint {
  date: string;
  me: number | null;
  market: number | null;
}

const LABEL: Record<number, string> = { [-1]: "비관", 0: "중립", 1: "낙관" };
const MARKET_LABEL: Record<number, string> = { [-1]: "위험 회피", 0: "중립", 1: "위험 선호" };

export default function StanceChart({ points }: { points: StancePoint[] }) {
  if (points.length === 0) return <p className="text-sm text-ink-3">정리된 일기가 쌓이면 내 전망과 시장 분위기를 비교해 보여드립니다.</p>;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-4 text-sm" aria-label="범례">
        <li className="flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded-full" style={{ background: "var(--series-1)" }} aria-hidden /> 내 전망 (일기)
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded-full" style={{ background: "var(--series-2)" }} aria-hidden /> 시장 분위기 (그날 시황)
        </li>
      </ul>
      <div className="h-48" role="img" aria-label="일기별 내 전망과 그날 시장 분위기">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`}
              tick={{ fill: "var(--text-3)", fontSize: 12 }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              minTickGap={20}
            />
            <YAxis
              domain={[-1.2, 1.2]}
              ticks={[-1, 0, 1]}
              tickFormatter={(v: number) => LABEL[v] ?? ""}
              tick={{ fill: "var(--text-3)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip
              cursor={{ stroke: "var(--text-3)", strokeWidth: 1 }}
              contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 13 }}
              labelFormatter={(d) => `${Number(String(d).slice(5, 7))}월 ${Number(String(d).slice(8, 10))}일`}
              formatter={(v, key) => (key === "me" ? [LABEL[Number(v)], "내 전망"] : [MARKET_LABEL[Number(v)], "시장 분위기"])}
            />
            <Line dataKey="me" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
            <Line dataKey="market" stroke="var(--series-2)" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
