"use client";

import { useState, useTransition } from "react";
import { removeDrawings, runCommand, saveChartSettings } from "@/app/chart/actions";
import { COLOR_VAR, KIND_LABEL, peakLevels, type ChartSettings, type Drawing, type DrawingData } from "@/lib/chart-shared";
import type { Candle } from "@/lib/quotes";

const fmt = (v: number, currency: string) =>
  currency === "KRW" ? `${Math.round(v).toLocaleString("ko-KR")}원` : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// 공모가가 있는 종목(상장 1년 안)은 상장 기준 예시, 아니면 최근 기간 기준 예시
const EXAMPLES_RECENT = [
  "최근 3개월 최고가를 고점으로 정하고 −10%, −20%, −30% 분할매수선을 그려줘",
  "최근 3개월 저점 두 개를 잇는 지지 추세선을 오른쪽으로 연장해서 그려줘",
  "볼린저 밴드 상단과 하단에 수평선을 그려줘",
  "AI가 그린 그림을 모두 지워줘",
];
const EXAMPLES_IPO = [
  "상장 이후 최고가를 고점으로 정하고 −10%, −20%, −30% 분할매수선을 그려줘",
  "상장 이후 저점 두 개를 잇는 지지 추세선을 오른쪽으로 연장해서 그려줘",
  "공모가와 상장 첫날 시가 사이를 구간으로 표시해줘",
  "AI가 그린 그림을 모두 지워줘",
];

// 명령창 (차트 카드 맨 위 한 줄): 자연어로 지시하면 Claude 가 작도한다 (가격 숫자는 서버 코드가 계산).
export function CommandPanel({
  companyId,
  bbPeriod,
  hasIpo,
  onDone,
}: {
  companyId: string;
  bbPeriod: number;
  hasIpo: boolean;
  onDone: (d: Drawing[], s: ChartSettings) => void;
}) {
  const [text, setText] = useState("");
  const [showExamples, setShowExamples] = useState(false);
  const [reply, setReply] = useState<{ text: string; added: number; changes: string[]; failed: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (command: string) => {
    if (!command.trim() || pending) return;
    setError(null);
    setReply(null);
    setShowExamples(false);
    startTransition(async () => {
      const r = await runCommand(companyId, command, bbPeriod);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onDone(r.value.drawings, r.value.settings);
      setReply({ text: r.value.result.reply, ...r.value.result });
      setText("");
    });
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(text);
      }}
    >
      <div className="flex gap-2">
        <label htmlFor="chart-command" className="sr-only">
          AI에게 작도 명령
        </label>
        <input
          id="chart-command"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          autoComplete="off"
          placeholder="AI에게 명령 — 예: 12월 고점에서 −15% 선을 빨간색으로 그려줘"
          className="min-h-11 min-w-0 flex-1 rounded-full bg-alt px-5 text-[15px] placeholder:text-ink-3 focus:ring-2 focus:ring-accent-fill focus:outline-none"
        />
        <button
          type="submit"
          disabled={pending || !text.trim()}
          className="min-h-11 flex-none rounded-full bg-accent-fill px-5 text-[15px] font-semibold text-white disabled:opacity-40"
        >
          {pending ? "그리는 중…" : "그리기"}
        </button>
        <button
          type="button"
          aria-expanded={showExamples}
          onClick={() => setShowExamples((v) => !v)}
          className="min-h-11 flex-none rounded-full px-3 text-sm text-ink-2 hover:bg-alt"
        >
          예시
        </button>
      </div>
      {showExamples && (
        <div className="flex flex-wrap gap-2">
          {(hasIpo ? EXAMPLES_IPO : EXAMPLES_RECENT).map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={pending}
              onClick={() => run(ex)}
              className="rounded-full bg-alt px-3 py-1.5 text-left text-xs text-ink-2 hover:bg-line disabled:opacity-40"
            >
              {ex}
            </button>
          ))}
        </div>
      )}
      <div role="status" className="text-sm empty:hidden">
        {pending && <p className="px-2 text-ink-3">AI가 차트를 보고 그리는 중입니다… 보통 10~30초 걸립니다.</p>}
        {error && <p className="px-2 text-mood-off">그리지 못했습니다: {error}</p>}
        {reply && (
          <div className="flex items-start gap-3 rounded-[18px] bg-alt px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-ink">{reply.text}</p>
              {reply.added > 0 && (
                <p className="text-xs text-ink-3">
                  그림 {reply.added}개 추가 · 가격은 AI가 고른 기준(고가·저가·고점·공모가·볼린저 밴드 ± %)으로 프로그램이 계산했습니다.
                </p>
              )}
              {reply.changes.length > 0 && <p className="text-xs font-semibold text-eyebrow">바뀐 것: {reply.changes.join(" / ")}</p>}
              {reply.failed.length > 0 && <p className="text-xs text-mood-off">그리지 못한 것: {reply.failed.join(" / ")}</p>}
            </div>
            <button type="button" onClick={() => setReply(null)} aria-label="답변 닫기" className="flex-none px-1 text-ink-3 hover:text-ink">
              ✕
            </button>
          </div>
        )}
      </div>
    </form>
  );
}

// 고점 입력 → 분할매수 가격선 (고점 × (1 − 단계%)).
export function PeakPanel({
  companyId,
  currency,
  settings,
  candles,
  onSaved,
}: {
  companyId: string;
  currency: string;
  settings: ChartSettings;
  candles: Candle[];
  onSaved: (s: ChartSettings) => void;
}) {
  const [peak, setPeak] = useState(settings.peak?.toString() ?? "");
  const [steps, setSteps] = useState(settings.steps.join(", "));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // AI 명령으로 고점이 바뀌면 입력칸도 맞춘다
  const [seen, setSeen] = useState(settings);
  if (seen !== settings) {
    setSeen(settings);
    setPeak(settings.peak?.toString() ?? "");
    setSteps(settings.steps.join(", "));
  }

  const top = candles.reduce<Candle | null>((b, c) => (!b || c.high > b.high ? c : b), null);
  const last = candles.at(-1)?.close;
  const parsedSteps = steps
    .split(/[,\s]+/)
    .map((s) => Number(s.replace(/[%−-]/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const preview = peakLevels({ peak: Number(peak) > 0 ? Number(peak) : null, steps: parsedSteps });

  const save = (nextPeak: number | null) =>
    startTransition(async () => {
      const r = await saveChartSettings(companyId, nextPeak, parsedSteps);
      if (r.ok) {
        onSaved(r.value);
        setMsg(nextPeak ? "저장했습니다. 차트에 선이 그려졌습니다." : "고점을 지웠습니다.");
      } else setMsg(r.error);
    });

  return (
    <div className="flex flex-col gap-3 rounded-[28px] bg-surface p-4 sm:p-6">
      <h3 className="text-[17px] font-semibold tracking-[-0.02em]">고점 · 분할매수선</h3>
      <p className="text-sm text-ink-3">고점을 직접 넣으면 단계별 하락 가격을 계산해 차트에 선으로 그립니다.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-ink-3">
          고점 ({currency === "KRW" ? "원" : "$"})
          <input
            inputMode="decimal"
            value={peak}
            onChange={(e) => setPeak(e.target.value.replace(/[^0-9.]/g, ""))}
            className="min-h-10 w-32 rounded-[12px] bg-alt px-3 text-[15px] text-ink tabular-nums focus:ring-2 focus:ring-accent-fill focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-3">
          단계 (고점 대비 하락 %)
          <input
            value={steps}
            onChange={(e) => setSteps(e.target.value)}
            className="min-h-10 w-36 rounded-[12px] bg-alt px-3 text-[15px] text-ink focus:ring-2 focus:ring-accent-fill focus:outline-none"
          />
        </label>
        <button
          type="button"
          disabled={pending || !(Number(peak) > 0)}
          onClick={() => save(Number(peak))}
          className="min-h-10 rounded-full bg-accent-fill px-5 text-sm font-semibold text-white disabled:opacity-40"
        >
          저장
        </button>
        {settings.peak && (
          <button type="button" disabled={pending} onClick={() => save(null)} className="min-h-10 rounded-full px-3 text-sm text-ink-2 hover:bg-alt">
            고점 지우기
          </button>
        )}
      </div>
      {top && (
        <button type="button" onClick={() => setPeak(String(top.high))} className="self-start text-sm text-accent hover:underline">
          기간 최고가로 채우기 ({top.date.slice(5).replace("-", "/")} {fmt(top.high, currency)})
        </button>
      )}
      {preview.length > 0 && (
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-ink-3">
            <tr>
              <th className="py-1.5 font-medium">단계</th>
              <th className="py-1.5 font-medium">가격</th>
              <th className="py-1.5 font-medium">현재가 대비</th>
            </tr>
          </thead>
          <tbody>
            {preview.map((lv) => (
              <tr key={lv.step} className="border-t border-line">
                <td className="py-2">고점 −{lv.step}%</td>
                <td className="py-2 font-semibold">{fmt(lv.price, currency)}</td>
                <td className="py-2 text-ink-2">{last ? `${(((lv.price - last) / last) * 100).toFixed(1)}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {msg && (
        <p className="text-sm text-ink-2" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}

function describe(d: DrawingData, currency: string): string {
  switch (d.kind) {
    case "hline":
      return fmt(d.price, currency);
    case "trend":
      return `${d.a.date.slice(5)} ${fmt(d.a.price, currency)} → ${d.b.date.slice(5)} ${fmt(d.b.price, currency)}${d.extend ? " · 연장" : ""}`;
    case "zone":
      return `${fmt(d.bottom, currency)}~${fmt(d.top, currency)} · ${d.from.slice(5)}~${d.to.slice(5)}`;
    case "text":
      return `"${d.text}" · ${d.date.slice(5)}`;
  }
}

// 그림 목록: 선택·삭제, AI 그림만 / 전부 지우기 (두 번 눌러 확인).
export function DrawingList({
  companyId,
  currency,
  drawings,
  selected,
  onSelect,
  onChange,
}: {
  companyId: string;
  currency: string;
  drawings: Drawing[];
  selected: number | null;
  onSelect: (id: number) => void;
  onChange: (d: Drawing[]) => void;
}) {
  const [confirm, setConfirm] = useState<"ai" | "all" | null>(null);
  const [pending, startTransition] = useTransition();
  const remove = (target: { id: number } | { scope: "ai" | "all" }) =>
    startTransition(async () => {
      const r = await removeDrawings(companyId, target);
      if (r.ok) onChange(r.value);
      setConfirm(null);
    });
  const aiCount = drawings.filter((d) => d.source === "ai").length;

  return (
    <div className="flex flex-col gap-3 rounded-[28px] bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[17px] font-semibold tracking-[-0.02em]">그림 {drawings.length}개</h3>
        <div className="ml-auto flex gap-1">
          {confirm ? (
            <>
              <span className="self-center text-sm text-ink-2">{confirm === "ai" ? `AI 그림 ${aiCount}개` : `그림 ${drawings.length}개`}를 지울까요?</span>
              <button type="button" disabled={pending} onClick={() => remove({ scope: confirm })} className="min-h-8 rounded-full bg-mood-off-soft px-3 text-sm font-semibold text-mood-off">
                지우기
              </button>
              <button type="button" onClick={() => setConfirm(null)} className="min-h-8 rounded-full px-3 text-sm text-ink-2 hover:bg-alt">
                취소
              </button>
            </>
          ) : (
            <>
              {aiCount > 0 && (
                <button type="button" onClick={() => setConfirm("ai")} className="min-h-8 rounded-full px-3 text-sm text-ink-2 hover:bg-alt">
                  AI 그림 지우기
                </button>
              )}
              {drawings.length > 0 && (
                <button type="button" onClick={() => setConfirm("all")} className="min-h-8 rounded-full px-3 text-sm text-ink-2 hover:bg-alt">
                  모두 지우기
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {drawings.length === 0 ? (
        <p className="text-sm text-ink-3">아직 그림이 없습니다. 위의 도구로 직접 그리거나 AI에게 명령해 보세요.</p>
      ) : (
        <ul className="flex flex-col">
          {drawings.map((d) => (
            <li key={d.id} className={`flex items-center gap-3 border-t border-line py-2 first:border-t-0 ${selected === d.id ? "bg-alt" : ""}`}>
              <span className="h-3 w-3 flex-none rounded-full" style={{ background: COLOR_VAR[d.color] }} aria-hidden />
              <button type="button" onClick={() => onSelect(d.id)} className="flex min-w-0 flex-1 flex-col text-left" title={d.prompt ?? undefined}>
                <span className="text-sm font-semibold">
                  {d.label ?? KIND_LABEL[d.data.kind]}
                  <span className="ml-2 text-xs font-normal text-ink-3">
                    {KIND_LABEL[d.data.kind]} · {d.source === "ai" ? "AI" : "직접"}
                  </span>
                </span>
                <span className="truncate text-xs text-ink-2 tabular-nums">{describe(d.data, currency)}</span>
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => remove({ id: d.id })}
                aria-label={`${d.label ?? KIND_LABEL[d.data.kind]} 삭제`}
                className="min-h-8 rounded-full px-3 text-sm text-ink-3 hover:bg-alt hover:text-mood-off"
              >
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
