"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CombinedTrend, RateDecision, TrendGroup, TrendSeries } from "@/lib/econ";

// 올해의 흐름: 금리·물가·고용·주가를 % 한 축에 겹쳐 그린다 (이중 축 없음).
// 범례 칩을 눌러 선을 켜고 끄며, y축은 켜진 선에 맞춰 다시 잡힌다. 금리 결정일은 세로 점선으로 표시한다.

type Row = Record<string, string | number | null>;

const COLOR = (slot: number) => `var(--series-${slot})`;

const PRESETS: { id: string; label: string; groups: TrendGroup[] }[] = [
  { id: "all", label: "전체", groups: ["rates", "macro", "stocks"] },
  { id: "macro", label: "금리·물가·고용", groups: ["rates", "macro"] },
  { id: "stocks", label: "주가", groups: ["stocks"] },
];

function pct(v: number, signedValue: boolean): string {
  const n = Math.abs(v).toFixed(2);
  if (!signedValue) return `${v < 0 ? "−" : ""}${n}%`;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${n}%`;
}

// 등락률·증가율은 부호를 붙이고, 금리·실업률·상승률 수준은 그대로
const isSigned = (s: TrendSeries) => s.group === "stocks" || s.key === "payrolls";

function fmtDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}월 ${d}일`;
}

// 1·2·2.5·5 × 10^k 간격의 깔끔한 y축 눈금
function niceTicks(values: number[]): number[] {
  if (values.length === 0) return [0, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const raw = (max - min || Math.abs(max) || 1) / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.5; v += step) ticks.push(Number(v.toFixed(10)));
  if (ticks[ticks.length - 1] < max) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(10)));
  return ticks;
}

function tickDecimals(ticks: number[]): number {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  for (let d = 0; d <= 4; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 4;
}

// 각 날짜에서 그 시점까지의 마지막 값 (월별 계열은 다음 발표 전까지 같은 값)
function carryForward(rows: Row[], keys: string[]): Row[] {
  const last: Record<string, number | null> = {};
  return rows.map((r) => {
    const out: Row = { date: r.date };
    for (const k of keys) {
      if (typeof r[k] === "number") last[k] = r[k] as number;
      out[k] = last[k] ?? null;
    }
    return out;
  });
}

// 그래프의 세로 점선과 아래 목록을 잇는 번호. 좁은 화면에서도 겹치지 않게 짧게 쓴다.
const MARK = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫"];
const mark = (i: number) => MARK[i] ?? `(${i + 1})`;

function decisionText(d: RateDecision): string {
  const diff = d.upper - d.prevUpper;
  const verb = diff > 0 ? "인상" : "인하";
  const when = d.announced ? `${fmtDate(d.announced)} 발표, ${fmtDate(d.date)} 적용` : `${fmtDate(d.date)} 적용`;
  return `${when}: ${d.prevLower.toFixed(2)}~${d.prevUpper.toFixed(2)}% → ${d.lower.toFixed(2)}~${d.upper.toFixed(2)}% (${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(2)}%p ${verb})`;
}

export default function CombinedTrendChart({ trend }: { trend: CombinedTrend }) {
  const { series, rows, decisions, failed } = trend;
  const [visible, setVisible] = useState<Set<string>>(() => new Set(series.map((s) => s.key)));
  const filled = useMemo(
    () =>
      carryForward(
        rows,
        series.map((s) => s.key),
      ),
    [rows, series],
  );

  const shown = series.filter((s) => visible.has(s.key));
  const yTicks = niceTicks(
    rows.flatMap((r) => shown.flatMap((s) => (typeof r[s.key] === "number" ? [r[s.key] as number] : []))),
  );
  const yDecimals = tickDecimals(yTicks);
  const ticks = rows.map((r) => String(r.date)).filter((d, i, all) => i === 0 || d.slice(0, 7) !== all[i - 1].slice(0, 7));
  const latest = filled.at(-1);
  const activePreset = PRESETS.find(
    (p) => series.filter((s) => p.groups.includes(s.group)).map((s) => s.key).sort().join() === [...visible].sort().join(),
  )?.id;

  function toggle(key: string) {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key); // 최소 한 개는 남긴다
      } else next.add(key);
      return next;
    });
  }

  function applyPreset(groups: TrendGroup[]) {
    setVisible(new Set(series.filter((s) => groups.includes(s.group)).map((s) => s.key)));
  }

  if (series.length === 0) {
    return <p className="rounded-[28px] bg-surface p-10 text-[17px] text-ink-3">지표 데이터를 불러오지 못했습니다.</p>;
  }

  return (
    <article className="flex min-w-0 flex-col gap-6 rounded-[28px] bg-surface p-6 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label="빠른 보기" className="flex flex-wrap gap-1 rounded-full bg-line p-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={activePreset === p.id}
              onClick={() => applyPreset(p.groups)}
              className={`min-h-9 rounded-full px-4 text-sm ${
                activePreset === p.id ? "bg-surface font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-2 hover:text-ink"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-3">선 이름을 눌러 켜고 끌 수 있습니다</p>
      </div>

      <ul aria-label="범례" className="flex flex-wrap gap-2">
        {series.map((s) => {
          const on = visible.has(s.key);
          const v = latest?.[s.key];
          return (
            <li key={s.key}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(s.key)}
                title={s.basis}
                className={`flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm transition-opacity ${
                  on ? "border-line-strong bg-surface" : "border-transparent bg-alt opacity-50"
                }`}
              >
                <span className="h-[3px] w-4 rounded-full" style={{ background: COLOR(s.slot) }} aria-hidden />
                <span className="text-ink-2">{s.label}</span>
                {typeof v === "number" && <span className="font-semibold tabular-nums">{pct(v, isSigned(s))}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="h-[360px] sm:h-[440px]" role="img" aria-label="2026년 금리·물가·고용·주가 추이 (모두 % 기준)">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={filled} margin={{ top: 28, right: 16, bottom: 0, left: 0 }}>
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
              tickFormatter={(v: number) => `${v.toFixed(yDecimals)}%`}
              tick={{ fill: "var(--text-3)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={52}
            />
            {yTicks[0] < 0 && <ReferenceLine y={0} stroke="var(--border-strong)" />}
            {decisions.map((d, i) => (
              <ReferenceLine
                key={d.date}
                x={d.date}
                stroke="var(--text-3)"
                strokeDasharray="4 4"
                label={{ value: mark(i), position: "top", fill: "var(--text-2)", fontSize: 14, fontWeight: 600 }}
              />
            ))}
            <Tooltip
              cursor={{ stroke: "var(--text-3)", strokeWidth: 1 }}
              content={({ active, label, payload }) => {
                if (!active || !label) return null;
                const row = payload?.[0]?.payload as Row | undefined;
                if (!row) return null;
                return (
                  <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] shadow-[0_4px_16px_rgba(0,0,0,0.12)]">
                    <p className="mb-1.5 text-ink-3">{fmtDate(String(label))}</p>
                    {shown.map((s) => (
                      <p key={s.key} className="flex items-center justify-between gap-5 tabular-nums">
                        <span className="flex items-center gap-1.5 text-ink-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: COLOR(s.slot) }} aria-hidden />
                          {s.label}
                        </span>
                        <span className="font-semibold text-ink">
                          {typeof row[s.key] === "number" ? pct(row[s.key] as number, isSigned(s)) : "–"}
                        </span>
                      </p>
                    ))}
                  </div>
                );
              }}
            />
            {shown.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.label}
                type={s.step || s.monthly ? "stepAfter" : "linear"}
                stroke={COLOR(s.slot)}
                strokeWidth={2}
                dot={false}
                connectNulls
                isAnimationActive={false}
                activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {decisions.length > 0 && (
        <div className="rounded-[18px] bg-alt p-5">
          <h3 className="mb-2 text-[15px] font-semibold">올해 금리 결정 (그래프의 점선)</h3>
          <ul className="flex flex-col gap-1 text-[15px] text-ink-2 tabular-nums">
            {decisions.map((d, i) => (
              <li key={d.date} className="flex gap-2">
                <span className="font-semibold text-ink">{mark(i)}</span>
                <span>{decisionText(d)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-1 text-xs leading-[1.55] text-ink-3">
        <p>
          모두 % 기준 · 금리: 그대로 · 물가(CPI)·고용(비농업): 전년 같은 달 대비 · 실업률: 그대로 · 나스닥·S&amp;P 500: 2026년 첫 거래일 종가 대비
        </p>
        <p>
          물가·실업률·고용은 월별 발표라 다음 발표 전까지 같은 값으로 이어집니다. 2025년 10월 CPI가 발표되지 않아 2026년 10월 물가 상승률은
          계산할 수 없어, 물가 선은 마지막으로 계산된 9월 값이 이어집니다. FRED 에 아직 반영되지 않은 금리 결정은 연준 발표를 기준으로 넣었습니다.
        </p>
        <p>출처: FRED (DFEDTARU·DFEDTARL, DGS2, DGS10, CPIAUCSL, UNRATE, PAYEMS, NASDAQCOM, SP500)</p>
        {failed.length > 0 && <p className="text-up">불러오지 못한 지표: {failed.join(", ")}</p>}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-accent">월말 값 표로 보기</summary>
        <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-line">
          <table className="w-full text-left tabular-nums">
            <thead className="sticky top-0 bg-alt text-xs text-ink-3">
              <tr>
                <th className="px-3 py-2 font-medium">월</th>
                {series.map((s) => (
                  <th key={s.key} className="px-3 py-2 text-right font-medium whitespace-nowrap">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filled
                .filter((r, i, all) => i === all.length - 1 || String(r.date).slice(0, 7) !== String(all[i + 1].date).slice(0, 7))
                .map((r) => (
                  <tr key={String(r.date)} className="border-t border-line">
                    <td className="px-3 py-1.5 whitespace-nowrap text-ink-2">{fmtDate(String(r.date))}</td>
                    {series.map((s) => (
                      <td key={s.key} className="px-3 py-1.5 text-right">
                        {typeof r[s.key] === "number" ? pct(r[s.key] as number, isSigned(s)) : "–"}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}
