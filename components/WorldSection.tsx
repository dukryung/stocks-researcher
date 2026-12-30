import Link from "next/link";
import { SectionHeader } from "./ui";
import { COMPANY_BY_ID } from "@/lib/companies";
import { changeClass, formatBriefingDate, formatPct } from "@/lib/format";
import { MACRO_INDICATORS, formatMacroChange } from "@/lib/macro";
import type { WorldDay } from "@/lib/queries";
import {
  IMPACT_LABEL,
  REGION_LABEL,
  RISK_LABEL,
  TREND_LABEL,
  TYPE_LABEL,
  WORLD_REGIONS,
  sortIssues,
  type WorldIssue,
  type WorldRisk,
} from "@/lib/world";

// 오늘의 세계: 지역 순서(미국·중국·한국·일본·유럽·남미·기타)로 이슈 카드.
// 이슈 옆 지표·주가 변화는 그날 브리핑 스냅샷(09:00 수집 시점)에서 코드가 붙인다 (Claude 는 관련 지표 id 만 고른다).

const RISK_TEXT: Record<WorldRisk, string> = { low: "text-mood-on", elevated: "text-eyebrow", high: "text-mood-off" };
const SEVERITY_LABEL = { 1: "참고", 2: "주요", 3: "핵심" } as const;
const SEVERITY_CLASS = { 1: "bg-alt text-ink-3", 2: "bg-alt text-ink", 3: "bg-mood-off-soft text-mood-off" } as const;

function IssueCard({ issue, day }: { issue: WorldIssue; day: WorldDay }) {
  // n일째: 전날부터 이어짐 · 다시 등장: 며칠 빠졌다가 돌아옴 (첫 등장일) · 새 이슈
  const trend =
    issue.days > 1
      ? `${issue.days}일째 · ${TREND_LABEL[issue.trend]}`
      : issue.trend === "new"
        ? "새 이슈"
        : `다시 등장 · 첫 ${issue.first_date.slice(5).replace("-", "/")} · ${TREND_LABEL[issue.trend]}`;
  return (
    <article className="flex flex-col gap-3 rounded-[22px] bg-surface p-6">
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        <span className={`rounded-full px-2.5 py-0.5 ${SEVERITY_CLASS[issue.severity]}`}>{SEVERITY_LABEL[issue.severity]}</span>
        <span className="rounded-full bg-alt px-2.5 py-0.5 text-ink-2">{TYPE_LABEL[issue.type]}</span>
        <Link
          href={`/world?issue=${encodeURIComponent(issue.key)}`}
          className={`rounded-full px-2.5 py-0.5 hover:underline ${issue.trend === "escalating" ? "bg-mood-off-soft text-mood-off" : issue.trend === "easing" ? "bg-mood-on-soft text-mood-on" : "bg-accent-soft text-accent"}`}
          title="이 이슈의 흐름 보기"
        >
          {trend}
        </Link>
      </div>
      <h4 className="text-[19px] leading-[1.35] font-semibold tracking-[-0.01em]">{issue.title}</h4>
      <p className="text-[15px] leading-[1.6]">{issue.what}</p>
      <p className="text-[15px] leading-[1.6] text-ink-2">{issue.why}</p>

      {(issue.indicators.length > 0 || issue.companies.length > 0 || issue.impacts.length > 0) && (
        <div className="flex flex-wrap gap-1.5 text-[13px] tabular-nums">
          {issue.impacts.map((im) => (
            <span key={im} className="rounded-full border border-line px-2.5 py-0.5 text-ink-2">
              {IMPACT_LABEL[im]}
            </span>
          ))}
          {issue.indicators.map((id) => {
            const ind = MACRO_INDICATORS.find((i) => i.id === id);
            const v = day.indicators[id];
            if (!ind) return null;
            return (
              <span key={id} className="rounded-full bg-alt px-2.5 py-0.5">
                {ind.name}{" "}
                {/* 변화가 정확히 0 이면 장 시작 전 스냅샷일 가능성이 커서 숫자를 생략한다 */}
                {v && v.change !== 0 && <span className={changeClass(v.change)}>{formatMacroChange(ind, v)}</span>}
              </span>
            );
          })}
          {issue.companies.map((id) => {
            const c = COMPANY_BY_ID.get(id);
            const q = day.prices?.[id];
            if (!c) return null;
            return (
              <Link key={id} href={`/company/${id}`} className="rounded-full bg-alt px-2.5 py-0.5 hover:bg-line">
                {c.nameKo} {q && q.changePct !== 0 && <span className={changeClass(q.changePct)}>{formatPct(q.changePct)}</span>}
              </Link>
            );
          })}
        </div>
      )}
      {issue.watch && (
        <p className="text-sm text-ink-3">
          <span className="font-semibold text-ink-2">지켜볼 것</span> {issue.watch}
        </p>
      )}
    </article>
  );
}

export default function WorldSection({
  day,
  limit,
  region,
  type,
  title = "오늘의 세계.",
}: {
  day: WorldDay | null;
  limit?: number; // 메인: 중요한 이슈만 이만큼
  region?: string;
  type?: string;
  title?: string;
}) {
  if (!day) {
    return (
      <>
        <SectionHeader eyebrow="정치 · 지정학" title={title} />
        <p className="rounded-[28px] bg-surface p-8 text-[17px] text-ink-2">
          아직 정리된 이슈가 없습니다. 매일 09:00 수집 때 미국·중국·한국·일본·유럽·남미의 정치·지정학 이슈를 함께 정리합니다.
        </p>
      </>
    );
  }
  const w = day.world;
  let issues = sortIssues(w.issues).filter((i) => (!region || i.region === region) && (!type || i.type === type));
  const total = issues.length;
  if (limit) {
    const important = issues.filter((i) => i.severity >= 2);
    issues = sortIssues([...(important.length >= 3 ? important : issues)].sort((a, b) => b.severity - a.severity).slice(0, limit));
  }
  const groups = WORLD_REGIONS.map((r) => ({ region: r, items: issues.filter((i) => i.region === r) })).filter((g) => g.items.length > 0);

  return (
    <>
      <SectionHeader
        eyebrow={`정치 · 지정학 · ${formatBriefingDate(day.date)}`}
        title={
          <>
            오늘의 세계, 위험 <span className={RISK_TEXT[w.risk]}>{RISK_LABEL[w.risk]}.</span>
          </>
        }
        description={`핵심 이슈 ${w.risk_basis.severe}개 · 주요 이슈 ${w.risk_basis.moderate}개 · ${w.risk_basis.regions}개 지역. 위험 온도는 이슈의 중요도로 정합니다 (핵심 2개 이상 높음, 핵심 1개 또는 주요 3개 이상 보통).`}
      />
      {groups.length === 0 ? (
        <p className="rounded-[28px] bg-surface p-8 text-ink-2">조건에 맞는 이슈가 없습니다.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {groups.map((g) => (
            <section key={g.region} className="flex flex-col gap-3">
              <h3 className="flex items-baseline gap-2 text-[21px] font-semibold tracking-[-0.02em]">
                {REGION_LABEL[g.region]}
                <span className="text-sm font-normal text-ink-3">{g.items.length}개</span>
              </h3>
              <div className="grid gap-3 lg:grid-cols-2">
                {g.items.map((i) => (
                  <IssueCard key={i.key} issue={i} day={day} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {limit && (
        <Link href={`/world?date=${day.date}`} className="self-start text-[17px] text-accent hover:underline">
          {total > issues.length ? `이슈 ${total}개 모두 보기 · 지난 기록 ›` : "지난 기록·이슈 흐름 보기 ›"}
        </Link>
      )}
    </>
  );
}
