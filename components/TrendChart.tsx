"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendChart as Chart } from "@/lib/econ";

// "올해의 흐름" 차트 카드 하나. 같은 단위의 계열만 한 축에 그린다 (이중 축 없음).
// 계열이 2개 이상이면 범례(최신 값 포함) + 선 끝 라벨, 하나면 범례 없이 제목이 이름 역할을 한다.

type Row = Record<string, string | number | null>;

const COLOR = (slot: number) => `var(--series-${slot})`;

function fmt(v: number, chart: Chart, withUnit = true): string {
  const n = v
    .toLocaleString("ko-KR", { minimumFractionDigits: chart.decimals, maximumFractionDigits: chart.decimals })
    .replace(/^-/, "−");
  if (!withUnit || !chart.unit) return n;
  return chart.unit === "%" ? `${n}%` : `${n}${chart.unit}`;
}

function fmtDate(date: string, chart: Chart): string {
  const [y, m, d] = date.split("-").map(Number);
  return chart.frequency === "monthly" ? `${y}년 ${m}월` : `${m}월 ${d}일`;
}

// 1·2·2.5·5 × 10^k 간격의 깔끔한 y축 눈금 (자동 눈금은 2.2/2.8/3.3 처럼 들쭉날쭉하다)
function niceTicks(rows: Row[], keys: string[], zero: boolean): number[] {
  const values = rows.flatMap((r) => keys.flatMap((k) => (typeof r[k] === "number" ? [r[k] as number] : [])));
  if (zero) values.push(0);
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const raw = (max - min || Math.abs(max) || 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Number(v.toFixed(10)));
  if (ticks[ticks.length - 1] < max) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(10)));
  return ticks;
}

// 눈금 간격을 정확히 나타내는 소수 자릿수 (간격 0.25 → 2자리, 2.5 → 1자리)
function tickDecimals(ticks: number[]): number {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  for (let d = 0; d <= 4; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 4;
}

function lastIndex(rows: Row[], key: string): number {
  for (let i = rows.length - 1; i >= 0; i--) if (typeof rows[i][key] === "number") return i;
  return -1;
}

function firstIndex(rows: Row[], key: string): number {
  return rows.findIndex((r) => typeof r[key] === "number");
}

function signed(v: number, digits: number): string {
  const s = Math.abs(v).toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}

// 머리말 한 줄: 연초 대비 변화 또는 올해 누적
function summaryText(chart: Chart, key: string): string | null {
  const rows = chart.rows;
  const a = firstIndex(rows, key);
  const b = lastIndex(rows, key);
  if (a < 0 || b < 0) return null;
  const first = rows[a][key] as number;
  const last = rows[b][key] as number;
  const since = `${fmtDate(String(rows[a].date), { ...chart, frequency: "monthly" }).replace("2026년 ", "")} 대비`;
  if (chart.summary === "sum") {
    const total = rows.reduce((s, r) => s + (typeof r[key] === "number" ? (r[key] as number) : 0), 0);
    return `올해 누적 ${signed(total, 0)}${chart.unit}`;
  }
  if (chart.summary === "pct") return `${since} ${signed((last / first - 1) * 100, 1)}%`;
  return `${since} ${signed(last - first, 2)}%p`;
}

// 월말 값만 뽑은 표 (일별 계열도 한 달에 한 줄)
function monthlyTable(chart: Chart): Row[] {
  const byMonth = new Map<string, Row>();
  for (const r of chart.rows) {
    const m = String(r.date).slice(0, 7);
    const prev = byMonth.get(m) ?? { date: m };
    for (const s of chart.series) if (typeof r[s.key] === "number") prev[s.key] = r[s.key];
    byMonth.set(m, prev);
  }
  return [...byMonth.values()];
}

function TooltipBox({
  active,
  label,
  chart,
  row,
}: {
  active?: boolean;
  label?: string;
  chart: Chart;
  row?: Row;
}) {
  if (!active || !label || !row) return null;
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] shadow-[0_4px_16px_rgba(0,0,0,0.12)]">
      <p className="mb-1.5 text-ink-3">{fmtDate(label, chart)}</p>
      {chart.series.map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-5 tabular-nums">
          <span className="flex items-center gap-1.5 text-ink-2">
            <span className="h-2 w-2 rounded-full" style={{ background: COLOR(s.slot) }} aria-hidden />
            {s.label}
          </span>
          <span className="font-semibold text-ink">{typeof row[s.key] === "number" ? fmt(row[s.key] as number, chart) : "–"}</span>
        </p>
      ))}
    </div>
  );
}

export default function TrendChart({ chart }: { chart: Chart }) {
  const rows = chart.rows;
  const multi = chart.series.length > 1;
  const main = chart.series[0];
  const mainLast = lastIndex(rows, main.key);

  // x축 눈금: 각 달의 첫 데이터 날짜
  const ticks = rows
    .map((r) => String(r.date))
    .filter((d, i, all) => i === 0 || d.slice(0, 7) !== all[i - 1].slice(0, 7));

  const latestDate = mainLast >= 0 ? fmtDate(String(rows[mainLast].date), chart) : "";
  const yTicks = niceTicks(
    rows,
    chart.series.map((s) => s.key),
    !!chart.zeroLine,
  );
  const yDecimals = tickDecimals(yTicks);

  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-[28px] bg-surface p-6 sm:p-8">
      <div className="flex flex-col gap-1">
        <h3 className="text-[21px] font-semibold tracking-[-0.02em]">{chart.title}</h3>
        {chart.error ? (
          <p className="text-sm text-ink-3">{chart.error}</p>
        ) : multi ? (
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1" aria-label="범례">
            {chart.series.map((s) => {
              const i = lastIndex(rows, s.key);
              return (
                <li key={s.key} className="flex items-center gap-1.5 text-sm">
                  <span className="h-[3px] w-4 rounded-full" style={{ background: COLOR(s.slot) }} aria-hidden />
                  <span className="text-ink-2">{s.label}</span>
                  {i >= 0 && <span className="font-semibold tabular-nums">{fmt(rows[i][s.key] as number, chart)}</span>}
                </li>
              );
            })}
            <li className="text-sm text-ink-3">{latestDate}</li>
          </ul>
        ) : (
          mainLast >= 0 && (
            <p className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
              <span className="text-[28px] font-bold tracking-[-0.02em]">{fmt(rows[mainLast][main.key] as number, chart)}</span>
              <span className="text-sm text-ink-2">{summaryText(chart, main.key)}</span>
              <span className="text-sm text-ink-3">{latestDate}</span>
            </p>
          )
        )}
      </div>

      {!chart.error && rows.length > 1 && (
        <div
          className="h-56"
          role="img"
          aria-label={`${chart.title} 추이, ${fmtDate(String(rows[0].date), chart)}부터 ${latestDate}까지`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: multi ? 64 : 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="date"
                ticks={ticks}
                interval="preserveStartEnd"
                minTickGap={16}
                tickFormatter={(d: string) => `${Number(d.slice(5, 7))}월`}
                tick={{ fill: "var(--text-3)", fontSize: 12 }}
                axisLine={{ stroke: "var(--border)" }}
                tickLine={false}
              />
              <YAxis
                domain={[yTicks[0], yTicks[yTicks.length - 1]]}
                ticks={yTicks}
                tickFormatter={(v: number) => fmt(v, { ...chart, decimals: yDecimals }, false)}
                tick={{ fill: "var(--text-3)", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={chart.unit === "%" ? 36 : 56}
              />
              {chart.zeroLine && <ReferenceLine y={0} stroke="var(--border-strong)" />}
              <Tooltip
                cursor={{ stroke: "var(--text-3)", strokeWidth: 1 }}
                content={({ active, label, payload }) => (
                  <TooltipBox
                    active={active}
                    label={label as string | undefined}
                    chart={chart}
                    row={payload?.[0]?.payload as Row | undefined}
                  />
                )}
              />
              {chart.series.map((s) => {
                const end = lastIndex(rows, s.key);
                return (
                  <Line
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    type={chart.step?.includes(s.key) ? "stepAfter" : "linear"}
                    stroke={COLOR(s.slot)}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                    activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
                    label={
                      multi
                        ? (p: { x?: number | string; y?: number | string; index?: number }) =>
                            p.index === end ? (
                              <text
                                key={`${s.key}-end`}
                                x={Number(p.x) + 8}
                                y={Number(p.y)}
                                dy={4}
                                fontSize={12}
                                fontWeight={600}
                                fill="var(--text-2)"
                              >
                                {s.label}
                              </text>
                            ) : (
                              <g key={`${s.key}-${p.index}`} />
                            )
                        : undefined
                    }
                  />
                );
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <p className="text-xs leading-[1.5] text-ink-3">출처: FRED · {chart.note}</p>

      {!chart.error && rows.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-accent">월별 표로 보기</summary>
          <div className="mt-3 max-h-64 overflow-auto rounded-xl border border-line">
            <table className="w-full text-left tabular-nums">
              <thead className="sticky top-0 bg-alt text-xs text-ink-3">
                <tr>
                  <th className="px-3 py-2 font-medium">{chart.frequency === "monthly" ? "월" : "월말"}</th>
                  {chart.series.map((s) => (
                    <th key={s.key} className="px-3 py-2 text-right font-medium">
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthlyTable(chart).map((r) => (
                  <tr key={String(r.date)} className="border-t border-line">
                    <td className="px-3 py-1.5 text-ink-2">{Number(String(r.date).slice(5, 7))}월</td>
                    {chart.series.map((s) => (
                      <td key={s.key} className="px-3 py-1.5 text-right">
                        {typeof r[s.key] === "number" ? fmt(r[s.key] as number, chart) : "–"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </article>
  );
}
