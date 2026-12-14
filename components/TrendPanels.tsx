"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Brush, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CombinedTrend, RateDecision, TrendSeries } from "@/lib/econ";

// 올해의 흐름: TradingView 분할 창처럼 시간축을 공유하는 창들.
//   ① 금리·물가·고용 (모두 %, 범례로 선 켜기/끄기)  ② 신규 실업수당 청구 (주간·4주 평균, 건수)
//   ③ 나스닥 100 (지수)  ④ S&P 500 (지수)  ⑤ 유가 (WTI·브렌트, 달러/배럴)
// - 모든 창은 같은 데이터 배열을 같은 구간으로 잘라 쓰고 syncId 로 묶여, 십자선이 함께 움직인다.
// - 맨 아래 브러시나 기간 버튼으로 구간을 바꾸면 모든 창이 함께 확대·이동한다.
// - 값은 툴팁 상자 대신 각 창 머리말에 십자선 날짜 기준으로 보인다.
// - y축 폭을 같게 둬서 모든 창의 날짜 위치가 세로로 정확히 맞는다.

type Row = Record<string, string | number | null>;

const SYNC_ID = "trends";
const Y_WIDTH = 64;
const MARGIN = { top: 8, right: 16, bottom: 0, left: 0 };
const COLOR = (slot: number) => `var(--series-${slot})`;

const RANGES = [
  { id: "1m", label: "1개월", months: 1 },
  { id: "3m", label: "3개월", months: 3 },
  { id: "6m", label: "6개월", months: 6 },
  { id: "all", label: "올해 전체", months: 0 },
];

// 그래프의 세로 점선과 아래 목록을 잇는 번호
const MARK = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫"];
const mark = (i: number) => MARK[i] ?? `(${i + 1})`;

function fmtDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}월 ${d}일`;
}

function pct(v: number, signedValue: boolean): string {
  const n = Math.abs(v).toFixed(2);
  if (!signedValue) return `${v < 0 ? "−" : ""}${n}%`;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${n}%`;
}

const index = (v: number, digits = 2) =>
  v.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

// 1·2·2.5·5 × 10^k 간격의 깔끔한 y축 눈금
function niceTicks(values: number[], count = 5): number[] {
  if (values.length === 0) return [0, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const raw = (max - min || Math.abs(max) || 1) / count;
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

// 각 날짜에서 그 시점까지의 마지막 값 (월별 지표는 다음 발표 전까지, 지수는 휴장일에 직전 종가).
// `${key}@` 에 그 값의 실제 날짜를 (머리말 "n월 n일 종가" 용),
// `${key}~` 에 그날 실제로 있는 값만 둔다 (가격 선은 휴장일에 평평한 점을 찍지 않고 이어 그리게).
function carryForward(rows: Row[], keys: string[]): Row[] {
  const last: Record<string, number | null> = {};
  const lastDate: Record<string, string | null> = {};
  return rows.map((r) => {
    const out: Row = { date: r.date };
    for (const k of keys) {
      if (typeof r[k] === "number") {
        last[k] = r[k] as number;
        lastDate[k] = String(r.date);
      }
      out[k] = last[k] ?? null;
      out[`${k}@`] = lastDate[k] ?? null;
      out[`${k}~`] = typeof r[k] === "number" ? (r[k] as number) : null;
    }
    return out;
  });
}

const valuesOf = (rows: Row[], keys: string[]) =>
  rows.flatMap((r) => keys.flatMap((k) => (typeof r[k] === "number" ? [r[k] as number] : [])));

function decisionText(d: RateDecision): string {
  const diff = d.upper - d.prevUpper;
  const verb = diff > 0 ? "인상" : "인하";
  const when = d.announced ? `${fmtDate(d.announced)} 발표, ${fmtDate(d.date)} 적용` : `${fmtDate(d.date)} 적용`;
  return `${when}: ${d.prevLower.toFixed(2)}~${d.prevUpper.toFixed(2)}% → ${d.lower.toFixed(2)}~${d.upper.toFixed(2)}% (${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(2)}%p ${verb})`;
}

const isSigned = (s: TrendSeries) => s.key === "payrolls";

type HoverHandler = (state: { activeTooltipIndex?: number | string | null } | undefined) => void;

// 창 하나: 머리말 + 선그래프. 모든 창이 같은 rows·syncId·y축 폭·여백을 쓴다.
function Pane({
  title,
  header,
  rows,
  lines,
  height,
  yFormat,
  yTicks,
  decisions,
  showMarks,
  showXAxis,
  rawLines = false,
  onHover,
  onLeave,
}: {
  rawLines?: boolean; // 가격 창: 실제 값이 있는 날만 점을 찍는다 (다른 시장만 열린 날 평평해지지 않게)
  title: string;
  header: ReactNode;
  rows: Row[];
  lines: TrendSeries[];
  height: number;
  yFormat: (v: number) => string;
  yTicks: number[];
  decisions: RateDecision[];
  showMarks: boolean;
  showXAxis: boolean;
  onHover: HoverHandler;
  onLeave: () => void;
}) {
  const xTicks = rows.map((r) => String(r.date)).filter((d, i, all) => i === 0 || d.slice(0, 7) !== all[i - 1].slice(0, 7));
  const inRange = (date: string) => rows.length > 0 && date >= String(rows[0].date) && date <= String(rows[rows.length - 1].date);
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0" aria-label={title}>
      {header}
      <div style={{ height }} role="img" aria-label={`${title} 추이`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={rows}
            syncId={SYNC_ID}
            // 날짜 축이 없는 창은 맨 아래 y축 숫자가 잘리지 않게 아래 여백을 둔다
            margin={{ ...MARGIN, top: showMarks ? 24 : 8, bottom: showXAxis ? 0 : 10 }}
            onMouseMove={onHover}
            onMouseLeave={onLeave}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              ticks={xTicks}
              interval="preserveStartEnd"
              minTickGap={16}
              tickFormatter={(d: string) => `${Number(d.slice(5, 7))}월`}
              tick={showXAxis ? { fill: "var(--text-3)", fontSize: 12 } : false}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              height={showXAxis ? 24 : 1}
            />
            <YAxis
              domain={[yTicks[0], yTicks[yTicks.length - 1]]}
              ticks={yTicks}
              tickFormatter={yFormat}
              tick={{ fill: "var(--text-3)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={Y_WIDTH}
            />
            {decisions.map((d, i) =>
              inRange(d.date) ? (
                <ReferenceLine
                  key={d.date}
                  x={d.date}
                  stroke="var(--text-3)"
                  strokeDasharray="4 4"
                  label={showMarks ? { value: mark(i), position: "top", fill: "var(--text-2)", fontSize: 14, fontWeight: 600 } : undefined}
                />
              ) : null,
            )}
            {/* 상자 없이 십자선만: 값은 머리말에 보인다 */}
            <Tooltip content={() => null} cursor={{ stroke: "var(--text-3)", strokeWidth: 1 }} />
            {lines.map((s) => (
              <Line
                key={s.key}
                dataKey={rawLines ? `${s.key}~` : s.key}
                name={s.label}
                type={s.step || s.monthly || s.weekly ? "stepAfter" : "linear"}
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
    </section>
  );
}

export default function TrendPanels({ trend }: { trend: CombinedTrend }) {
  const { series, rows, decisions, failed } = trend;
  const macro = series.filter((s) => s.group === "rates" || s.group === "macro");
  const claims = series.filter((s) => s.group === "claims");
  const stocks = series.filter((s) => s.group === "stocks");
  const oil = series.filter((s) => s.group === "oil");
  // 맨 위 % 창 아래의 가격 창들: 지수마다 하나, 유가는 WTI·브렌트를 한 창에
  // unit: index = 지수, money = 달러, count = 건수(주간 지표)
  const pricePanes: { id: string; title: string; lines: TrendSeries[]; unit: "index" | "money" | "count" }[] = [
    ...(claims.length > 0 ? [{ id: "claims", title: "신규 실업수당 청구", lines: claims, unit: "count" as const }] : []),
    ...stocks.map((s) => ({ id: s.key, title: s.label, lines: [s], unit: "index" as const })),
    ...(oil.length > 0 ? [{ id: "oil", title: "유가", lines: oil, unit: "money" as const }] : []),
  ];

  // 시간축은 거래일만: 기준금리 데이터는 주말에도 날짜가 있어, 그대로 두면 지수가 주말마다 평평하게 이어진다.
  // 직전 값 채우기를 먼저 해서 주말에 발표된 월별 값도 다음 거래일에 반영되게 하고,
  // 금리 결정일과 마지막 날은 남긴다.
  const filled = useMemo(() => {
    const all = carryForward(
      rows,
      series.map((s) => s.key),
    );
    const decisionDays = new Set(decisions.map((d) => d.date));
    const marketKeys = ["ndx", "sp500", "y2", "y10", "wti", "brent"].filter((k) => series.some((s) => s.key === k));
    if (marketKeys.length === 0) return all;
    return all.filter(
      (r, i) =>
        i === all.length - 1 ||
        decisionDays.has(String(r.date)) ||
        marketKeys.some((k) => typeof rows[i][k] === "number"),
    );
  }, [rows, series, decisions]);
  const lastIndex = Math.max(filled.length - 1, 0);

  const [range, setRange] = useState({ start: 0, end: lastIndex });
  const [hover, setHover] = useState<number | null>(null);
  const [visible, setVisible] = useState<Set<string>>(() => new Set(macro.map((s) => s.key)));

  const view = filled.slice(range.start, range.end + 1);
  const at = hover !== null && view[hover] ? view[hover] : view[view.length - 1];
  const atDate = at ? fmtDate(String(at.date)) : "";
  const shownMacro = macro.filter((s) => visible.has(s.key));

  const macroTicks = niceTicks(valuesOf(view, shownMacro.map((s) => s.key)));
  const macroDecimals = tickDecimals(macroTicks);

  function setMonths(months: number) {
    if (months === 0) return setRange({ start: 0, end: lastIndex });
    const end = String(filled[lastIndex].date);
    const from = new Date(`${end}T00:00:00Z`);
    from.setUTCMonth(from.getUTCMonth() - months);
    const fromStr = from.toISOString().slice(0, 10);
    const start = Math.max(0, filled.findIndex((r) => String(r.date) >= fromStr));
    setRange({ start, end: lastIndex });
  }

  const activeRange = RANGES.find((r) => {
    if (r.months === 0) return range.start === 0 && range.end === lastIndex;
    if (range.end !== lastIndex) return false;
    const end = new Date(`${String(filled[lastIndex]?.date)}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() - r.months);
    const fromStr = end.toISOString().slice(0, 10);
    return range.start === Math.max(0, filled.findIndex((row) => String(row.date) >= fromStr));
  })?.id;

  function toggle(key: string) {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key); // 최소 한 개는 남긴다
      } else next.add(key);
      return next;
    });
  }

  const onHover: HoverHandler = (s) => {
    const i = s?.activeTooltipIndex;
    setHover(i === undefined || i === null ? null : Number(i));
  };
  const onLeave = () => setHover(null);

  if (series.length === 0 || filled.length === 0) {
    return <p className="rounded-[28px] bg-surface p-10 text-[17px] text-ink-3">지표 데이터를 불러오지 못했습니다.</p>;
  }

  type Unit = (typeof pricePanes)[number]["unit"];
  const priceText = (v: number, unit: Unit) =>
    unit === "money" ? `$${index(v)}` : unit === "count" ? `${Math.round(v).toLocaleString("ko-KR")}건` : index(v);
  // 값의 날짜 표시: 주간 지표는 기준 주(그 주 마지막 날), 가격은 종가
  const dateText = (date: string, unit: Unit) => (unit === "count" ? `${fmtDate(date)} 주` : `${fmtDate(date)} 종가`);
  const UNIT_NOTE: Record<Unit, string | null> = { index: null, money: "달러/배럴", count: "주간 · 계절조정" };

  // 가격 창 머리말: 십자선 날짜 값 + 실제 날짜 + 보이는 기간의 등락률. 선이 여럿이면(유가·청구) 선마다 한 줄.
  function priceHeader(pane: (typeof pricePanes)[number]) {
    const multi = pane.lines.length > 1;
    // 선마다 실제 종가 날짜가 다를 수 있다 (WTI·브렌트는 FRED 에 따로 올라온다).
    // 모두 같으면 한 번만, 다르면 값마다 날짜를 붙인다.
    const dates = pane.lines.map((s) => at?.[`${s.key}@`]).filter((d): d is string => typeof d === "string");
    const sameDate = dates.length > 0 && dates.every((d) => d === dates[0]);
    const closeDate = sameDate ? dates[0] : null;
    return (
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums">
        <h3 className="text-[17px] font-semibold tracking-[-0.02em]">
          {pane.title}
          {UNIT_NOTE[pane.unit] && <span className="ml-1.5 text-sm font-normal text-ink-3">{UNIT_NOTE[pane.unit]}</span>}
        </h3>
        {pane.lines.map((s) => {
          const v = at?.[s.key];
          const first = view.find((r) => typeof r[s.key] === "number")?.[s.key];
          const change = typeof v === "number" && typeof first === "number" ? (v / first - 1) * 100 : null;
          return (
            <span key={s.key} className="flex items-baseline gap-2">
              {multi && (
                <span className="flex items-center gap-1.5 text-sm text-ink-2">
                  <span className="h-[3px] w-4 self-center rounded-full" style={{ background: COLOR(s.slot) }} aria-hidden />
                  {s.label}
                </span>
              )}
              {typeof v === "number" && <span className="text-[17px] font-semibold">{priceText(v, pane.unit)}</span>}
              {!sameDate && typeof at?.[`${s.key}@`] === "string" && (
                <span className="text-sm text-ink-3">({fmtDate(String(at[`${s.key}@`]))})</span>
              )}
              {change !== null && (
                <span className={`text-sm font-medium ${change > 0 ? "text-up" : change < 0 ? "text-down" : "text-ink-3"}`}>
                  {change > 0 ? "▲" : change < 0 ? "▼" : "–"} {Math.abs(change).toFixed(2)}%
                </span>
              )}
            </span>
          );
        })}
        {/* 금리 결정일처럼 장이 열리지 않은 날은 직전 종가라 실제 날짜를 붙인다 */}
        <span className="text-sm text-ink-3">
          {typeof closeDate === "string" && `${dateText(closeDate, pane.unit)} · `}기간 {fmtDate(String(view[0].date))}부터
        </span>
      </div>
    );
  }

  return (
    <article className="flex min-w-0 flex-col gap-5 rounded-[28px] bg-surface p-6 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="기간" className="flex flex-wrap gap-1 rounded-full bg-line p-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={activeRange === r.id}
              onClick={() => setMonths(r.months)}
              className={`min-h-9 rounded-full px-4 text-sm ${
                activeRange === r.id ? "bg-surface font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-2 hover:text-ink"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="text-sm font-semibold tabular-nums text-ink-2">
          {atDate}
          {hover === null && <span className="ml-1.5 font-normal text-ink-3">기준</span>}
        </p>
      </div>

      {macro.length > 0 && (
        <Pane
          title="금리·물가·고용"
          header={
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-semibold tracking-[-0.02em]">
                금리·물가·고용 <span className="text-sm font-normal text-ink-3">모두 % · 선 이름을 눌러 켜고 끄기</span>
              </h3>
              <ul aria-label="범례" className="flex flex-wrap gap-2">
                {macro.map((s) => {
                  const on = visible.has(s.key);
                  const v = at?.[s.key];
                  return (
                    <li key={s.key}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(s.key)}
                        title={s.basis}
                        className={`flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm transition-opacity ${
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
            </div>
          }
          rows={view}
          lines={shownMacro}
          height={300}
          yFormat={(v) => `${v.toFixed(macroDecimals)}%`}
          yTicks={macroTicks}
          decisions={decisions}
          showMarks
          showXAxis={false}
          onHover={onHover}
          onLeave={onLeave}
        />
      )}

      {pricePanes.map((pane, i) => {
        const ticks = niceTicks(
          valuesOf(
            view,
            pane.lines.map((s) => s.key),
          ),
          4,
        );
        const decimals = tickDecimals(ticks);
        // 건수는 '만' 단위 축 (200,000 → 20만)
        const manDecimals = tickDecimals(ticks.map((t) => t / 10000));
        const yFormat =
          pane.unit === "money"
            ? (v: number) => `$${index(v, decimals)}`
            : pane.unit === "count"
              ? (v: number) => `${(v / 10000).toFixed(manDecimals)}만`
              : (v: number) => index(v, decimals);
        return (
          <Pane
            key={pane.id}
            title={pane.title}
            header={priceHeader(pane)}
            rows={view}
            lines={pane.lines}
            height={190}
            yFormat={yFormat}
            yTicks={ticks}
            decisions={decisions}
            showMarks={false}
            showXAxis={i === pricePanes.length - 1}
            // 주간 지표는 기준일(토요일)이 거래일 시간축에 없어 이어 채운 값을 계단으로 그린다
            rawLines={pane.unit !== "count"}
            onHover={onHover}
            onLeave={onLeave}
          />
        );
      })}

      {/* 구간 선택기: 끌어서 모든 창의 기간을 함께 바꾼다 */}
      <div className="h-[64px]" aria-label="기간 선택 (양 끝을 끌어 조절)">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={filled} margin={MARGIN}>
            <YAxis width={Y_WIDTH} tick={false} axisLine={false} domain={["dataMin", "dataMax"]} />
            <Line
              dataKey={stocks[0]?.key ?? macro[0]?.key}
              stroke="var(--text-3)"
              strokeWidth={1}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
            <Brush
              dataKey="date"
              height={40}
              y={8}
              startIndex={range.start}
              endIndex={range.end}
              travellerWidth={10}
              stroke="var(--accent-fill)"
              fill="var(--bg-alt)"
              tickFormatter={(d: string) => fmtDate(d)}
              onChange={(r: { startIndex?: number; endIndex?: number }) => {
                if (r.startIndex === undefined || r.endIndex === undefined) return;
                setHover(null);
                setRange({ start: r.startIndex, end: r.endIndex });
              }}
            />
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
          모든 창은 같은 시간축을 씁니다. 한 창에 마우스를 올리면 모든 창에 같은 날짜가 표시되고, 기간 버튼이나 아래 선택기로 기간을 함께 바꿀 수
          있습니다.
        </p>
        <p>
          시간축은 거래일만 씁니다. 금리: 그대로 · 물가(CPI)·고용(비농업): 전년 같은 달 대비 · 실업률: 그대로 · 신규 실업수당 청구: 주간(그 주 토요일 기준)·4주 평균, 계절조정 건수, 다음 주 값까지 이어 그림 · 나스닥 100·S&amp;P 500: 일별 종가 · 유가: WTI·브렌트 일별 현물가(달러/배럴). 물가·실업률·고용은
          월별 발표라 다음 발표 전까지 같은 값으로 이어집니다. 2025년 10월 CPI가 발표되지 않아 2026년 10월 물가 상승률은 계산할 수 없어 9월 값이
          이어집니다. FRED 에 아직 반영되지 않은 금리 결정은 연준 발표를 기준으로 넣었습니다.
        </p>
        <p>출처: FRED (DFEDTARU·DFEDTARL, DGS2, DGS10, CPIAUCSL, UNRATE, PAYEMS, ICSA, IC4WSA, NASDAQ100, SP500, DCOILWTICO, DCOILBRENTEU)</p>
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
                        {typeof r[s.key] !== "number"
                          ? "–"
                          : s.group === "stocks"
                            ? index(r[s.key] as number)
                            : s.group === "oil"
                              ? `$${index(r[s.key] as number)}`
                              : s.group === "claims"
                                ? Math.round(r[s.key] as number).toLocaleString("ko-KR")
                            : pct(r[s.key] as number, isSigned(s))}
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
