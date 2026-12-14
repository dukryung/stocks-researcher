import { Suspense } from "react";
import AnalysisPoller from "./AnalysisPoller";
import FlowDiagram from "./FlowDiagram";
import TickerSpark, { type SparkPoint } from "./TickerSpark";
import { COMPANY_BY_ID } from "@/lib/companies";
import { formatBriefingDate, formatKst } from "@/lib/format";
import {
  STANCE_LABEL,
  compareClaims,
  compareStance,
  hashBody,
  marketContext,
  type AnalysisRow,
  type JournalAnalysis,
  type JournalEntry,
  type Verdict,
} from "@/lib/journal";
import { MACRO_MOOD_LABEL, type MacroSummary } from "@/lib/macro";
import { fetchAllQuotes, fetchHistory, type PricePoint } from "@/lib/quotes";

// 일기 한 편의 AI 정리: ① 생각의 흐름 ② 나 vs 시장 ③ 언급한 종목 ④ 원칙 점검 ⑤ 확인할 것.
// ②의 일치 판정과 ③의 수치는 코드가 계산한다 (lib/journal.ts compare*).

const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  same: { label: "같은 방향", cls: "bg-mood-on-soft text-mood-on" },
  opposite: { label: "반대 방향", cls: "bg-mood-off-soft text-mood-off" },
  mixed: { label: "일부 다름", cls: "bg-mood-neutral-soft text-mood-neutral" },
  none: { label: "비교 불가", cls: "bg-alt text-ink-3" },
};
const STANCE_VERDICT: Record<Verdict, string> = { same: "일치", opposite: "불일치", mixed: "일부 다름", none: "비교 불가" };

function Block({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <h3 className="text-[17px] font-semibold tracking-[-0.02em]">
        <span className="mr-1.5 text-ink-3">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function withMa20(points: PricePoint[]): SparkPoint[] {
  return points.map((p, i) => {
    if (i < 19) return { ...p, ma20: null };
    const win = points.slice(i - 19, i + 1);
    return { ...p, ma20: win.reduce((s, x) => s + x.close, 0) / 20 };
  });
}

// 주가 이력이 필요한 ②의 주장 표와 ③의 차트: 이력을 한 번만 받아 함께 그린다.
async function MarketSections({
  date,
  result,
  macro,
  stanceRow,
  note,
}: {
  date: string;
  result: JournalAnalysis;
  macro: MacroSummary | null;
  stanceRow: React.ReactNode;
  note: React.ReactNode;
}) {
  const ids = [...new Set([...result.companies, ...result.claims.filter((c) => c.subject_type === "company").map((c) => c.subject)])]
    .filter((id) => COMPANY_BY_ID.has(id))
    .slice(0, 6);
  const [quotes, ...histories] = await Promise.all([
    fetchAllQuotes(),
    ...ids.map((id) =>
      fetchHistory(COMPANY_BY_ID.get(id)!, 200).catch((e): PricePoint[] => {
        console.error(`[journal] history ${id}:`, e);
        return [];
      }),
    ),
  ]);
  const byId = Object.fromEntries(ids.map((id, i) => [id, histories[i]]));
  const rows = compareClaims(result.claims, macro, byId, date);
  const chartIds = result.companies.filter((id) => byId[id]).slice(0, 4);

  return (
    <>
      <Block n="②" title="나 vs 시장">
      {stanceRow}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-[18px] border border-line">
          <table className="w-full min-w-[520px] text-left text-[15px]">
            <thead className="bg-alt text-xs text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-medium">일기 속 주장</th>
                <th className="px-4 py-2.5 font-medium">그날 시황 데이터</th>
                <th className="px-4 py-2.5 font-medium">판단</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-line align-top">
                  <td className="px-4 py-3">{r.claim}</td>
                  <td className="px-4 py-3 text-ink-2 tabular-nums">{r.data}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${VERDICT[r.verdict].cls}`}>
                      {VERDICT[r.verdict].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {note}
      </Block>
      {chartIds.length > 0 && (
        <Block n="③" title="언급한 종목">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3">
            {chartIds.map((id) => {
              const c = COMPANY_BY_ID.get(id)!;
              const points = withMa20(byId[id]).slice(-90);
              return (
                <TickerSpark
                  key={id}
                  name={c.nameKo}
                  currency={quotes[id]?.currency ?? (c.quote.source === "naver_kr" ? "KRW" : c.quote.source === "sina" ? "CNY" : "USD")}
                  points={points}
                  markDate={date}
                />
              );
            })}
          </div>
        </Block>
      )}
    </>
  );
}

export default async function AnalysisView({
  date,
  entry,
  analysis,
}: {
  date: string;
  entry: JournalEntry | null;
  analysis: AnalysisRow | null;
}) {
  if (!entry) return null;

  if (!analysis) {
    return (
      <p className="rounded-[28px] bg-surface p-8 text-[17px] text-ink-2">
        아직 정리하지 않았습니다. 위의 <span className="font-semibold text-ink">정리하기</span>를 누르면 AI가 생각의 흐름을 그림으로
        정리하고, 그날 시황과 같은 방향인지 비교해 드립니다.
      </p>
    );
  }
  if (analysis.status === "pending") {
    return (
      <div className="rounded-[28px] bg-surface p-8 text-[17px] text-ink-2" role="status">
        <AnalysisPoller />
        AI가 일기를 정리하고 있습니다… <span className="text-ink-3">({formatKst(analysis.requested_at)} 요청 · 보통 30초~1분)</span>
      </div>
    );
  }
  if (analysis.status === "error" || !analysis.result) {
    return (
      <p className="rounded-[28px] bg-surface p-8 text-[17px] text-ink-2" role="status">
        정리하지 못했습니다{analysis.error ? ` (${analysis.error})` : ""}. 위의 <span className="font-semibold text-ink">정리하기</span>를
        다시 눌러 주세요.
      </p>
    );
  }

  const r = analysis.result;
  // 비교 기준은 Claude 가 정리할 때 본 브리핑에 고정한다 (나중에 그날 브리핑이 생겨도 바뀌지 않게)
  const ctx = await marketContext(r.context_date ?? date);
  const macro = ctx?.macro ?? null;
  const stanceVerdict = compareStance(r.stance, macro?.mood);
  const stale = analysis.body_hash !== hashBody(entry.body);

  return (
    <article className="flex flex-col gap-5 rounded-[28px] bg-surface p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold text-ink-3">
          AI가 정리한 생각 · {analysis.finished_at ? formatKst(analysis.finished_at) : ""}
          {stale && <span className="ml-2 text-eyebrow">정리한 뒤 일기가 바뀌었습니다 — 다시 정리하기를 누르세요</span>}
        </p>
        <p className="text-[21px] leading-[1.5] font-semibold tracking-[-0.02em]">{r.summary}</p>
      </div>

      <Block n="①" title="생각의 흐름">
        <FlowDiagram nodes={r.flow.nodes} edges={r.flow.edges} />
      </Block>

      <Suspense
        fallback={
          <Block n="②" title="나 vs 시장">
            <p className="text-sm text-ink-3">시황 데이터와 비교하는 중…</p>
          </Block>
        }
      >
        <MarketSections
          date={date}
          result={r}
          macro={macro}
          stanceRow={
            <div className="flex flex-wrap items-center gap-3 rounded-[18px] bg-alt p-4">
              <span className="text-sm text-ink-2">내 전망</span>
              <span className="rounded-full bg-surface px-3 py-1 text-sm font-semibold">{STANCE_LABEL[r.stance]}</span>
              <span className="text-sm text-ink-2">그날 시황</span>
              <span className="rounded-full bg-surface px-3 py-1 text-sm font-semibold">
                {macro ? MACRO_MOOD_LABEL[macro.mood] : "정보 없음"}
              </span>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${VERDICT[stanceVerdict].cls}`}>
                {STANCE_VERDICT[stanceVerdict]}
              </span>
              <p className="w-full text-sm text-ink-3">{r.stance_reason}</p>
            </div>
          }
          note={
            <p className="text-xs text-ink-3">
              주장은 앞으로에 대한 생각이라, 그날의 지표 변화·최근 20거래일 주가 흐름·시장 분위기와 같은 방향인지로 비교합니다.
              {ctx && ` 비교 기준: ${formatBriefingDate(ctx.date)} 브리핑.`}
            </p>
          }
        />
      </Suspense>

      {r.principles.length > 0 && (
        <Block n="④" title="원칙 점검">
          <ul className="flex flex-col gap-2">
            {r.principles.map((p, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-[1.55]">
                <span
                  className={`mt-0.5 h-fit flex-none rounded-full px-2 py-0.5 text-xs font-semibold ${
                    p.aligned ? "bg-mood-on-soft text-mood-on" : "bg-mood-off-soft text-mood-off"
                  }`}
                >
                  {p.aligned ? "맞음" : "다름"}
                </span>
                <span className="text-ink-2">
                  {/* 정리할 때의 원칙 제목 (예전 정리는 번호만 있다) */}
                  <span className="font-semibold text-ink">{p.title ?? `원칙 ${p.principle}`}</span> — {p.note}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {r.checkpoints.length > 0 && (
        <Block n="⑤" title="나중에 확인할 것">
          <ul className="flex flex-col gap-1.5 text-[15px] text-ink-2">
            {r.checkpoints.map((c, i) => (
              <li key={i}>– {c}</li>
            ))}
          </ul>
        </Block>
      )}

      <p className="text-xs text-ink-3">AI 정리는 일기를 구조화한 것으로, 투자 판단을 대신하지 않습니다.</p>
    </article>
  );
}
