"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatPrice } from "@/lib/format";

// 일기에서 언급한 종목: 최근 종가 + 20일선, 일기 쓴 날 세로선.
export interface SparkPoint {
  date: string;
  close: number;
  ma20: number | null;
}

export default function TickerSpark({
  name,
  currency,
  points,
  markDate,
}: {
  name: string;
  currency: string;
  points: SparkPoint[];
  markDate: string | null;
}) {
  if (points.length < 2) return <p className="text-sm text-ink-3">{name}: 주가 데이터가 부족합니다.</p>;
  const at = points.filter((p) => !markDate || p.date <= markDate).at(-1) ?? points[points.length - 1];
  const gap = at.ma20 ? (at.close / at.ma20 - 1) * 100 : null;
  return (
    <div className="flex flex-col gap-1.5 rounded-[18px] bg-alt p-4">
      <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="font-semibold">{name}</span>
        <span className="font-semibold">{formatPrice(at.close, currency)}</span>
        {gap !== null && (
          <span className="text-sm text-ink-3">
            20일선 {formatPrice(at.ma20!, currency)} 대비 {gap >= 0 ? "+" : "−"}
            {Math.abs(gap).toFixed(1)}%
          </span>
        )}
        <span className="text-xs text-ink-3">({at.date.slice(5).replace("-", "/")} 종가)</span>
      </p>
      <div className="h-36" role="img" aria-label={`${name} 최근 주가와 20일선`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`}
              tick={{ fill: "var(--text-3)", fontSize: 11 }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              domain={["auto", "auto"]}
              tickFormatter={(v: number) => v.toLocaleString("ko-KR")}
              tick={{ fill: "var(--text-3)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={56}
            />
            {markDate && <ReferenceLine x={at.date} stroke="var(--text-3)" strokeDasharray="4 4" label={{ value: "일기", position: "top", fill: "var(--text-2)", fontSize: 11 }} />}
            <Tooltip
              cursor={{ stroke: "var(--text-3)", strokeWidth: 1 }}
              contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 12 }}
              formatter={(v, key) => [formatPrice(Number(v), currency), key === "ma20" ? "20일선" : "종가"]}
            />
            <Line dataKey="close" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="ma20" stroke="var(--series-2)" strokeWidth={1.5} strokeDasharray="5 3" dot={false} connectNulls isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-ink-3">
        <span className="mr-1 inline-block h-[3px] w-3 align-middle" style={{ background: "var(--series-1)" }} aria-hidden /> 종가
        <span className="mx-1 ml-3 inline-block h-[3px] w-3 align-middle" style={{ background: "var(--series-2)" }} aria-hidden /> 20일선
      </p>
    </div>
  );
}
