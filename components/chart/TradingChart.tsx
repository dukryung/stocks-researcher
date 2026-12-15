"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Logical,
  type MouseEventParams,
  type Time,
} from "lightweight-charts";
import { addDrawing, liveCandle, removeDrawings } from "@/app/chart/actions";
import {
  COLOR_LABEL,
  COLOR_VAR,
  DRAWING_COLORS,
  KIND_LABEL,
  BB_K,
  BB_PERIOD,
  bollinger,
  dateToIndex,
  indexToDate,
  peakLevels,
  type ChartPoint,
  type ChartSettings,
  type Drawing,
  type DrawingColor,
  type DrawingData,
  type DrawingKind,
} from "@/lib/chart-shared";
import type { Candle } from "@/lib/quotes";
import { CommandPanel, DrawingList, PeakPanel } from "./ChartPanels";

// 트레이딩뷰식 일봉 차트 (TradingView Lightweight Charts).
// 그림은 차트 위에 겹친 SVG 로 그린다: 날짜 → 봉 번호 → x, 가격 → y 를 매 프레임 확인해 확대·이동에 따라 다시 그린다.

type Tool = "select" | DrawingKind;
const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "select", label: "선택", hint: "그림을 눌러 선택 · 차트 드래그로 이동" },
  { id: "hline", label: "수평선", hint: "가격을 한 번 누르세요" },
  { id: "trend", label: "추세선", hint: "시작점과 끝점을 차례로 누르세요" },
  { id: "zone", label: "구간", hint: "상자의 두 모서리를 차례로 누르세요" },
  { id: "text", label: "텍스트", hint: "이름 칸에 글을 적고 놓을 곳을 누르세요" },
];
const RANGES = [
  { id: "1m", label: "1개월", bars: 22 },
  { id: "3m", label: "3개월", bars: 64 },
  { id: "all", label: "전체", bars: 0 },
] as const;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
// #rrggbb → 투명도 붙이기 (거래량 막대를 옅게)
const alpha = (hex: string, a: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + a : hex);

function movingAverage(candles: Candle[], n: number) {
  const out: { time: Time; value: number }[] = [];
  let sum = 0;
  candles.forEach((c, i) => {
    sum += c.close;
    if (i >= n) sum -= candles[i - n].close;
    if (i >= n - 1) out.push({ time: c.date, value: sum / n });
  });
  return out;
}

const fmt = (v: number, currency: string) =>
  currency === "KRW" ? Math.round(v).toLocaleString("ko-KR") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtVol = (v: number) => (v >= 1e8 ? `${(v / 1e8).toFixed(2)}억` : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString()}만` : String(v));

export interface JournalMark {
  date: string;
  summary: string | null;
}

export default function TradingChart({
  companyId,
  currency,
  initialCandles,
  initialDrawings,
  initialSettings,
  ipoPrice,
  marks,
}: {
  companyId: string;
  currency: string;
  initialCandles: Candle[];
  initialDrawings: Drawing[];
  initialSettings: ChartSettings;
  ipoPrice?: number;
  marks: JournalMark[];
}) {
  const [candles, setCandles] = useState(initialCandles);
  const [drawings, setDrawings] = useState(initialDrawings);
  const [settings, setSettings] = useState(initialSettings);
  const [tool, setTool] = useState<Tool>("select");
  const [extend, setExtend] = useState(true);
  const [color, setColor] = useState<DrawingColor>("accent");
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<ChartPoint[]>([]);
  const [hover, setHover] = useState<ChartPoint | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [show, setShow] = useState({ ma5: true, ma20: true, bb: true, ipo: true, levels: true, marks: true });
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("all");
  const [legendIdx, setLegendIdx] = useState<number | null>(null);
  const [liveAt, setLiveAt] = useState<string | null>(null);
  // 그림 레이어 좌표식: x = a·봉번호 + b, y 는 위(pTop)~아래(pBot) 가격을 h 픽셀에 1차로
  const [view, setView] = useState<{ a: number; b: number; pTop: number; pBot: number; w: number; h: number } | null>(null);
  const [pending, startTransition] = useTransition();

  const boxRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<{
    candle: ISeriesApi<"Candlestick">;
    volume: ISeriesApi<"Histogram">;
    ma5: ISeriesApi<"Line">;
    ma20: ISeriesApi<"Line">;
    bbUpper: ISeriesApi<"Line">;
    bbMiddle: ISeriesApi<"Line">;
    bbLower: ISeriesApi<"Line">;
    markers: ISeriesMarkersPluginApi<Time>;
  } | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const dates = useMemo(() => candles.map((c) => c.date), [candles]);
  const byDate = useMemo(() => new Map(candles.map((c, i) => [c.date, i])), [candles]);
  const bb = useMemo(() => bollinger(candles.map((c) => c.close)), [candles]);
  const markByDate = useMemo(() => {
    const m = new Map<string, JournalMark>();
    for (const j of marks) {
      if (dates.length === 0 || j.date < dates[0]) continue;
      m.set(dates[dateToIndex(dates, j.date)], j); // 휴장일 일기는 직전 거래일 봉에
    }
    return m;
  }, [marks, dates]);

  // 십자선 핸들러가 최신 날짜표를 보도록
  const byDateRef = useRef(byDate);
  useEffect(() => {
    byDateRef.current = byDate;
  }, [byDate]);

  // 차트 생성 (한 번) ---------------------------------------------------------------
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: cssVar("--text-3"),
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: 12,
      },
      grid: { vertLines: { color: cssVar("--border") }, horzLines: { color: cssVar("--border") } },
      rightPriceScale: { borderColor: cssVar("--border") },
      timeScale: { borderColor: cssVar("--border"), rightOffset: 6, barSpacing: 16, minBarSpacing: 3 },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: "ko-KR" },
    });
    const up = cssVar("--up");
    const down = cssVar("--down");
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      borderVisible: false,
      wickUpColor: up,
      wickDownColor: down,
      priceFormat: { type: "price", precision: currency === "KRW" ? 0 : 2, minMove: currency === "KRW" ? 1 : 0.01 },
    });
    candle.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.24 } });
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: "vol",
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const line = { lineWidth: 2 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    const ma5 = chart.addSeries(LineSeries, { ...line, color: cssVar("--series-4") });
    const ma20 = chart.addSeries(LineSeries, { ...line, color: cssVar("--series-7") });
    // 볼린저 밴드: 상·하단 가는 실선, 중심 점선 (밴드 사이 채움은 그림 레이어 SVG 에서)
    const band = { ...line, lineWidth: 1 as const, color: cssVar("--series-1") };
    const bbUpper = chart.addSeries(LineSeries, band);
    const bbMiddle = chart.addSeries(LineSeries, { ...band, lineStyle: LineStyle.Dashed });
    const bbLower = chart.addSeries(LineSeries, band);
    const markers = createSeriesMarkers(candle, []);
    chartRef.current = chart;
    seriesRef.current = { candle, volume, ma5, ma20, bbUpper, bbMiddle, bbLower, markers };

    // 다크 모드 전환 시 색 다시 읽기
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => {
      chart.applyOptions({
        layout: { textColor: cssVar("--text-3") },
        grid: { vertLines: { color: cssVar("--border") }, horzLines: { color: cssVar("--border") } },
        rightPriceScale: { borderColor: cssVar("--border") },
        timeScale: { borderColor: cssVar("--border") },
      });
      const u = cssVar("--up");
      const d = cssVar("--down");
      candle.applyOptions({ upColor: u, downColor: d, wickUpColor: u, wickDownColor: d });
      ma5.applyOptions({ color: cssVar("--series-4") });
      ma20.applyOptions({ color: cssVar("--series-7") });
      for (const b of [bbUpper, bbMiddle, bbLower]) b.applyOptions({ color: cssVar("--series-1") });
    };
    mq.addEventListener("change", onTheme);

    const onMove = (p: MouseEventParams<Time>) => {
      setLegendIdx(typeof p.time === "string" ? (byDateRef.current.get(p.time) ?? null) : null);
    };
    chart.subscribeCrosshairMove(onMove);

    // 확대·이동·가격축 변화를 매 프레임 확인해, 바뀌면 좌표 변환식(view)을 새로 담는다.
    // 시간축은 봉 번호에, 가격축은 가격에 1차식이라 두 점으로 정해진다.
    let raf = 0;
    let sig = "";
    const loop = () => {
      const ts = chart.timeScale();
      const x0 = ts.logicalToCoordinate(0 as Logical);
      const x1 = ts.logicalToCoordinate(1 as Logical);
      const h = chart.paneSize(0).height;
      const pTop = candle.coordinateToPrice(0);
      const pBot = candle.coordinateToPrice(h);
      const w = ts.width();
      if (x0 !== null && x1 !== null && pTop !== null && pBot !== null) {
        const s = `${x0},${x1},${pTop},${pBot},${w},${h}`;
        if (s !== sig) {
          sig = s;
          setView({ a: x1 - x0, b: x0, pTop, pBot, w, h });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener("change", onTheme);
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
    // currency 는 종목마다 고정
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 데이터 ---------------------------------------------------------------------------
  const firstData = useRef(true);
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    const up = alpha(cssVar("--up"), "66");
    const down = alpha(cssVar("--down"), "66");
    s.candle.setData(candles.map((c) => ({ time: c.date, open: c.open, high: c.high, low: c.low, close: c.close })));
    s.volume.setData(candles.map((c) => ({ time: c.date, value: c.volume, color: c.close >= c.open ? up : down })));
    s.ma5.setData(show.ma5 ? movingAverage(candles, 5) : []);
    s.ma20.setData(show.ma20 ? movingAverage(candles, 20) : []);
    const bbPoints = show.bb ? bb.flatMap((b, i) => (b ? [{ time: candles[i].date as Time, ...b }] : [])) : [];
    s.bbUpper.setData(bbPoints.map((b) => ({ time: b.time, value: b.upper })));
    s.bbMiddle.setData(bbPoints.map((b) => ({ time: b.time, value: b.middle })));
    s.bbLower.setData(bbPoints.map((b) => ({ time: b.time, value: b.lower })));
    if (firstData.current) {
      firstData.current = false;
      chartRef.current?.timeScale().fitContent();
    }
  }, [candles, bb, show.ma5, show.ma20, show.bb]);

  // 공모가선 · 분할매수선 (차트의 가격선)
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    priceLinesRef.current.forEach((l) => s.candle.removePriceLine(l));
    const lines: IPriceLine[] = [];
    if (show.ipo && ipoPrice) {
      lines.push(
        s.candle.createPriceLine({ price: ipoPrice, color: cssVar("--text-3"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "공모가" }),
      );
    }
    if (show.levels && settings.peak) {
      lines.push(
        s.candle.createPriceLine({ price: settings.peak, color: cssVar("--up"), lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: "고점" }),
      );
      for (const lv of peakLevels(settings)) {
        lines.push(
          s.candle.createPriceLine({
            price: lv.price,
            color: cssVar("--series-3"),
            lineWidth: 1,
            lineStyle: LineStyle.LargeDashed,
            axisLabelVisible: true,
            title: `고점 −${lv.step}%`,
          }),
        );
      }
    }
    priceLinesRef.current = lines;
  }, [settings, show.ipo, show.levels, ipoPrice]);

  // 일기 표시
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    s.markers.setMarkers(
      show.marks
        ? [...markByDate.keys()].sort().map((d) => ({ time: d, position: "aboveBar" as const, color: cssVar("--series-3"), shape: "circle" as const, text: "일기" }))
        : [],
    );
  }, [markByDate, show.marks]);

  // 실시간: 60초마다 오늘 봉 갱신 (화면이 보일 때만)
  useEffect(() => {
    const tickLive = async () => {
      if (document.visibilityState !== "visible") return;
      const c = await liveCandle(companyId);
      if (!c) return;
      setCandles((prev) => {
        const last = prev.at(-1);
        if (!last || c.date < last.date) return prev;
        return c.date === last.date ? [...prev.slice(0, -1), c] : [...prev, c];
      });
      setLiveAt(new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }));
    };
    const id = setInterval(tickLive, 60_000);
    return () => clearInterval(id);
  }, [companyId]);

  // 기간 버튼
  const applyRange = useCallback(
    (id: (typeof RANGES)[number]["id"]) => {
      setRange(id);
      const ts = chartRef.current?.timeScale();
      if (!ts) return;
      const r = RANGES.find((x) => x.id === id)!;
      if (r.bars === 0 || candles.length <= r.bars) ts.fitContent();
      else ts.setVisibleLogicalRange({ from: candles.length - r.bars, to: candles.length + 5 });
    },
    [candles.length],
  );

  // 좌표 변환 (view 의 1차식만 쓴다) ------------------------------------------------------
  const paneW = view?.w ?? 0;
  const paneH = view?.h ?? 0;
  const xOfIndex = (i: number) => (view ? view.a * i + view.b : null);
  const xOf = (date: string) => xOfIndex(dateToIndex(dates, date));
  const yOf = (price: number) => (view && view.pTop !== view.pBot ? ((view.pTop - price) / (view.pTop - view.pBot)) * view.h : null);

  // 마우스 위치 → (날짜, 가격). 봉의 시가·고가·저가·종가 10px 안이면 그 값에 붙인다.
  const pointAt = (x: number, y: number): ChartPoint | null => {
    if (!view || view.a === 0 || view.h === 0) return null;
    const idx = Math.max(0, Math.round((x - view.b) / view.a));
    let price = view.pTop - (y / view.h) * (view.pTop - view.pBot);
    const c = candles[idx];
    if (c) {
      for (const v of [c.high, c.low, c.open, c.close]) {
        const vy = yOf(v);
        if (vy !== null && Math.abs(vy - y) < 10) {
          price = v;
          break;
        }
      }
    }
    if (!(price > 0)) return null;
    return { date: indexToDate(dates, idx), price: Math.round(price * 100) / 100 };
  };

  const save = (data: DrawingData) => {
    startTransition(async () => {
      const r = await addDrawing(companyId, data, color, data.kind === "text" ? "" : label);
      if (r.ok) {
        setDrawings(r.value);
        setMessage(null);
      } else setMessage(r.error);
    });
  };

  const onLayerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = pointAt(e.clientX - rect.left, e.clientY - rect.top);
    if (!p) return;
    if (tool === "hline") {
      save({ kind: "hline", price: p.price });
      return;
    }
    if (tool === "text") {
      if (!label.trim()) {
        setMessage("텍스트 도구는 '이름·텍스트' 칸에 글을 먼저 적어 주세요.");
        return;
      }
      save({ kind: "text", date: p.date, price: p.price, text: label.trim() });
      setLabel("");
      return;
    }
    if (draft.length === 0) {
      setDraft([p]);
      return;
    }
    const a = draft[0];
    setDraft([]);
    if (tool === "trend") {
      const [s, t] = a.date <= p.date ? [a, p] : [p, a];
      if (s.date === t.date && s.price === t.price) return;
      save({ kind: "trend", a: s, b: t, extend });
    } else if (tool === "zone") {
      save({
        kind: "zone",
        top: Math.max(a.price, p.price),
        bottom: Math.min(a.price, p.price),
        from: a.date < p.date ? a.date : p.date,
        to: a.date < p.date ? p.date : a.date,
      });
    }
  };

  const deleteSelected = useCallback(() => {
    if (selected === null) return;
    const id = selected;
    setSelected(null);
    startTransition(async () => {
      const r = await removeDrawings(companyId, { id });
      if (r.ok) setDrawings(r.value);
      else setMessage(r.error);
    });
  }, [selected, companyId]);

  // Esc: 도구 취소 · Delete: 선택한 그림 삭제
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName);
      if (e.key === "Escape") {
        setDraft([]);
        setTool("select");
        setSelected(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && !typing) {
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteSelected]);

  // 그림 한 개 → SVG
  const renderShape = (d: { data: DrawingData; color: DrawingColor; label: string | null; id?: number }, preview = false) => {
    const stroke = COLOR_VAR[d.color];
    const isSel = d.id !== undefined && d.id === selected;
    const width = isSel ? 3 : 2;
    const hit = (path: React.ReactNode) =>
      d.id === undefined || tool !== "select" ? null : (
        <g
          className="cursor-pointer"
          style={{ pointerEvents: "auto" }}
          onClick={(e) => {
            e.stopPropagation();
            setSelected(d.id === selected ? null : d.id!);
          }}
        >
          {path}
        </g>
      );
    const tag = d.label ? `${d.label} ` : "";
    switch (d.data.kind) {
      case "hline": {
        const y = yOf(d.data.price);
        if (y === null) return null;
        return (
          <g key={d.id ?? "p"} opacity={preview ? 0.6 : 1}>
            <line x1={0} x2={paneW} y1={y} y2={y} stroke={stroke} strokeWidth={width} />
            <text x={6} y={y - 5} fill={stroke} fontSize={12} fontWeight={600}>
              {tag}
              {fmt(d.data.price, currency)}
            </text>
            {hit(<line x1={0} x2={paneW} y1={y} y2={y} stroke="transparent" strokeWidth={12} />)}
          </g>
        );
      }
      case "trend": {
        const { a, b } = d.data;
        const xa = xOf(a.date);
        const xb = xOf(b.date);
        const ya = yOf(a.price);
        const yb = yOf(b.price);
        if (xa === null || xb === null || ya === null || yb === null) return null;
        let x2 = xb;
        let y2 = yb;
        if (d.data.extend && xb !== xa) {
          // 같은 기울기로 오른쪽 끝까지
          x2 = paneW;
          y2 = ya + ((yb - ya) * (paneW - xa)) / (xb - xa);
        }
        return (
          <g key={d.id ?? "p"} opacity={preview ? 0.6 : 1}>
            <line x1={xa} y1={ya} x2={x2} y2={y2} stroke={stroke} strokeWidth={width} />
            <circle cx={xa} cy={ya} r={3} fill={stroke} />
            <circle cx={xb} cy={yb} r={3} fill={stroke} />
            {d.label && (
              <text x={xb + 6} y={yb - 6} fill={stroke} fontSize={12} fontWeight={600}>
                {d.label}
              </text>
            )}
            {hit(<line x1={xa} y1={ya} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />)}
          </g>
        );
      }
      case "zone": {
        const x1 = xOf(d.data.from);
        const x2 = xOf(d.data.to);
        const y1 = yOf(d.data.top);
        const y2 = yOf(d.data.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) return null;
        const r = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.max(Math.abs(x2 - x1), 2), height: Math.max(Math.abs(y2 - y1), 2) };
        return (
          <g key={d.id ?? "p"} opacity={preview ? 0.6 : 1}>
            <rect {...r} fill={stroke} fillOpacity={0.12} stroke={stroke} strokeWidth={isSel ? 2 : 1} />
            <text x={r.x + 6} y={r.y + 15} fill={stroke} fontSize={12} fontWeight={600}>
              {tag}
              {fmt(d.data.bottom, currency)}~{fmt(d.data.top, currency)}
            </text>
            {hit(<rect {...r} fill="transparent" />)}
          </g>
        );
      }
      case "text": {
        const x = xOf(d.data.date);
        const y = yOf(d.data.price);
        if (x === null || y === null) return null;
        return (
          <g key={d.id ?? "p"} opacity={preview ? 0.6 : 1}>
            <circle cx={x} cy={y} r={3} fill={stroke} />
            <text x={x + 6} y={y + 4} fill={stroke} fontSize={13} fontWeight={700} textDecoration={isSel ? "underline" : undefined}>
              {d.data.text}
            </text>
            {hit(<rect x={x - 4} y={y - 12} width={d.data.text.length * 13 + 16} height={24} fill="transparent" />)}
          </g>
        );
      }
    }
  };

  // 그리는 중인 미리보기
  const previewShape = (() => {
    if (tool === "select" || !hover) return null;
    if (tool === "hline") return { data: { kind: "hline" as const, price: hover.price }, color, label: label || null };
    if (draft.length === 0) return null;
    const a = draft[0];
    if (tool === "trend") {
      const [s, t] = a.date <= hover.date ? [a, hover] : [hover, a];
      return { data: { kind: "trend" as const, a: s, b: t, extend }, color, label: null };
    }
    if (tool === "zone") {
      return {
        data: {
          kind: "zone" as const,
          top: Math.max(a.price, hover.price),
          bottom: Math.min(a.price, hover.price),
          from: a.date < hover.date ? a.date : hover.date,
          to: a.date < hover.date ? hover.date : a.date,
        },
        color,
        label: null,
      };
    }
    return null;
  })();

  // 범례 (십자선 위치, 없으면 마지막 봉)
  const li = legendIdx ?? candles.length - 1;
  const lc = candles[li];
  const prevClose = candles[li - 1]?.close;
  const ma = (n: number) => (li >= n - 1 ? candles.slice(li - n + 1, li + 1).reduce((s, c) => s + c.close, 0) / n : null);
  const lMark = lc ? markByDate.get(lc.date) : undefined;
  const lBb = bb[li] ?? null;

  // 볼린저 밴드 사이 옅은 채움: 상단을 왼→오, 하단을 오→왼으로 이은 다각형
  const bandPath = (() => {
    if (!show.bb || !view) return null;
    const pts = bb.flatMap((b, i) => (b ? [{ i, b }] : []));
    if (pts.length < 2) return null;
    const up = pts.map(({ i, b }) => `${xOfIndex(i)},${yOf(b.upper)}`);
    const low = [...pts].reverse().map(({ i, b }) => `${xOfIndex(i)},${yOf(b.lower)}`);
    return `M${up.join("L")}L${low.join("L")}Z`;
  })();
  const toolHint = TOOLS.find((t) => t.id === tool)!.hint;

  const toggle = (k: keyof typeof show, text: string, swatch?: string) => (
    <label className="flex cursor-pointer items-center gap-1.5 text-sm text-ink-2">
      <input type="checkbox" checked={show[k]} onChange={(e) => setShow((s) => ({ ...s, [k]: e.target.checked }))} className="accent-[var(--accent-fill)]" />
      {swatch && <span className="h-0.5 w-4 rounded" style={{ background: swatch }} aria-hidden />}
      {text}
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      <CommandPanel
        companyId={companyId}
        onDone={(d, s) => {
          setDrawings(d);
          setSettings(s);
          setShow((x) => ({ ...x, levels: true }));
        }}
      />

      <div className="flex flex-col gap-3 rounded-[28px] bg-surface p-4 sm:p-6">
        {/* 도구 줄 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full bg-alt p-1" role="group" aria-label="기간">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => applyRange(r.id)}
                className={`min-h-8 rounded-full px-3 text-sm ${range === r.id ? "bg-surface font-semibold shadow-sm" : "text-ink-2"}`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap rounded-full bg-alt p-1" role="group" aria-label="그리기 도구">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tool === t.id}
                onClick={() => {
                  setTool(t.id);
                  setDraft([]);
                  setSelected(null);
                }}
                className={`min-h-8 rounded-full px-3 text-sm ${tool === t.id ? "bg-accent-fill font-semibold text-white" : "text-ink-2"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="색">
            {DRAWING_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`색: ${COLOR_LABEL[c]}`}
                aria-pressed={color === c}
                className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-ink" : "border-transparent"}`}
              >
                <span className="mx-auto block h-4 w-4 rounded-full" style={{ background: COLOR_VAR[c] }} />
              </button>
            ))}
          </div>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={40}
            placeholder="이름·텍스트 (선택)"
            className="min-h-8 w-40 rounded-full bg-alt px-3 text-sm placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent-fill"
          />
          {tool === "trend" && (
            <label className="flex items-center gap-1.5 text-sm text-ink-2">
              <input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} className="accent-[var(--accent-fill)]" />
              오른쪽으로 연장
            </label>
          )}
          {selected !== null && (
            <button type="button" onClick={deleteSelected} className="min-h-8 rounded-full bg-mood-off-soft px-3 text-sm font-semibold text-mood-off">
              선택한 그림 삭제
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {toggle("ma5", "5일선", "var(--series-4)")}
          {toggle("ma20", "20일선", "var(--series-7)")}
          {toggle("bb", `볼린저 밴드 (${BB_PERIOD}, ${BB_K})`, "var(--series-1)")}
          {ipoPrice && toggle("ipo", `공모가 ${fmt(ipoPrice, currency)}`)}
          {toggle("levels", "고점·분할매수선")}
          {toggle("marks", `일기 표시 (${markByDate.size})`, "var(--series-3)")}
          <span className="ml-auto text-xs text-ink-3">
            {pending ? "저장 중…" : toolHint}
            {liveAt && ` · 실시간 ${liveAt}`}
          </span>
        </div>
        {message && (
          <p className="text-sm text-mood-off" role="alert">
            {message}
          </p>
        )}

        {/* 차트 + 그림 레이어 */}
        <div className="relative h-[420px] sm:h-[540px]">
          <div ref={boxRef} className="absolute inset-0" />
          {lc && (
            <div className="pointer-events-none absolute top-1 left-2 z-10 flex flex-wrap gap-x-3 text-xs tabular-nums sm:text-[13px]">
              <span className="font-semibold">{lc.date}</span>
              <span>시 {fmt(lc.open, currency)}</span>
              <span>고 {fmt(lc.high, currency)}</span>
              <span>저 {fmt(lc.low, currency)}</span>
              <span className={lc.close >= (prevClose ?? lc.open) ? "text-up" : "text-down"}>
                종 {fmt(lc.close, currency)}
                {prevClose && ` (${(((lc.close - prevClose) / prevClose) * 100).toFixed(2)}%)`}
              </span>
              <span className="text-ink-3">거래량 {fmtVol(lc.volume)}</span>
              {show.ma5 && ma(5) !== null && <span style={{ color: "var(--series-4)" }}>MA5 {fmt(ma(5)!, currency)}</span>}
              {show.ma20 && ma(20) !== null && <span style={{ color: "var(--series-7)" }}>MA20 {fmt(ma(20)!, currency)}</span>}
              {show.bb && lBb && (
                <span style={{ color: "var(--series-1)" }}>
                  BB 상 {fmt(lBb.upper, currency)} · 중 {fmt(lBb.middle, currency)} · 하 {fmt(lBb.lower, currency)}
                  {lBb.upper > lBb.lower && ` · %B ${(((lc.close - lBb.lower) / (lBb.upper - lBb.lower)) * 100).toFixed(0)}`}
                </span>
              )}
              {show.bb && !lBb && candles.length < BB_PERIOD && (
                <span className="text-ink-3">볼린저 밴드는 봉 {BB_PERIOD}개부터 ({candles.length}/{BB_PERIOD})</span>
              )}
              {show.marks && lMark && (
                <span className="w-full truncate" style={{ color: "var(--series-3)" }}>
                  일기: {lMark.summary ?? "정리 전"}
                </span>
              )}
            </div>
          )}
          {paneW > 0 && (
            <svg
              className="pointer-events-none absolute top-0 left-0 z-[5]"
              width={paneW}
              height={paneH}
              aria-label="차트 위 그림"
            >
              <defs>
                <clipPath id="pane-clip">
                  <rect width={paneW} height={paneH} />
                </clipPath>
              </defs>
              <g clipPath="url(#pane-clip)">
                {bandPath && <path d={bandPath} fill="var(--series-1)" fillOpacity={0.07} aria-hidden />}
                {drawings.map((d) => renderShape(d))}
                {previewShape && renderShape(previewShape, true)}
                {draft[0] && (() => {
                  const x = xOf(draft[0].date);
                  const y = yOf(draft[0].price);
                  return x !== null && y !== null ? <circle cx={x} cy={y} r={4} fill={COLOR_VAR[color]} /> : null;
                })()}
              </g>
            </svg>
          )}
          {tool !== "select" && paneW > 0 && (
            <div
              className="absolute top-0 left-0 z-[6] cursor-crosshair"
              style={{ width: paneW, height: paneH }}
              onClick={onLayerClick}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHover(pointAt(e.clientX - rect.left, e.clientY - rect.top));
              }}
              onMouseLeave={() => setHover(null)}
              role="application"
              aria-label={`${KIND_LABEL[tool]} 그리기: ${toolHint}`}
            />
          )}
        </div>

        {markByDate.size > 0 && show.marks && (
          <p className="flex flex-wrap gap-2 text-sm">
            <span className="text-ink-3">일기에서 다룬 날</span>
            {[...markByDate.entries()].map(([d, j]) => (
              <Link key={d} href={`/journal/${j.date}`} className="text-accent hover:underline" title={j.summary ?? undefined}>
                {j.date.slice(5).replace("-", "/")}
              </Link>
            ))}
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <PeakPanel
          companyId={companyId}
          currency={currency}
          settings={settings}
          candles={candles}
          onSaved={(s) => {
            setSettings(s);
            setShow((x) => ({ ...x, levels: true }));
          }}
        />
        <DrawingList
          companyId={companyId}
          currency={currency}
          drawings={drawings}
          selected={selected}
          onSelect={(id) => {
            setTool("select");
            setSelected(id);
          }}
          onChange={setDrawings}
        />
      </div>
    </div>
  );
}
