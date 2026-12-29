import Link from "next/link";
import WorldSection from "@/components/WorldSection";
import { Section, SectionHeader } from "@/components/ui";
import { formatBriefingDate, formatKst } from "@/lib/format";
import { getWorldArticles, getWorldDay, issueTimeline, listWorldDays } from "@/lib/queries";
import {
  REGION_LABEL,
  RISK_LABEL,
  TREND_LABEL,
  TYPE_LABEL,
  WORLD_REGIONS,
  WORLD_TYPES,
  type WorldIssue,
  type WorldRisk,
} from "@/lib/world";

export const dynamic = "force-dynamic";

const RISK_DOT: Record<WorldRisk, string> = { low: "bg-mood-on", elevated: "bg-eyebrow", high: "bg-mood-off" };
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

function chip(href: string, label: string, on: boolean) {
  return (
    <Link
      key={href}
      href={href}
      aria-current={on ? "page" : undefined}
      className={`min-h-8 rounded-full px-3 py-1 text-sm whitespace-nowrap ${on ? "bg-ink font-semibold text-bg" : "bg-alt text-ink-2 hover:bg-line"}`}
    >
      {label}
    </Link>
  );
}

// 한 이슈의 흐름 (날짜별)
async function IssueView({ issueKey }: { issueKey: string }) {
  const rows = await issueTimeline(issueKey);
  const latest = rows.at(-1)?.issue;
  return (
    <Section>
      <Link href="/world" className="text-[15px] text-accent hover:underline">
        ‹ 오늘의 세계
      </Link>
      <SectionHeader
        eyebrow={latest ? `${REGION_LABEL[latest.region]} · ${TYPE_LABEL[latest.type]} · ${rows.length}일 다룸` : "이슈 흐름"}
        title={latest ? `${latest.title}.` : "이슈를 찾지 못했습니다."}
      />
      <ol className="flex flex-col gap-3">
        {rows.map(({ date, issue }) => (
          <li key={date} className="flex flex-col gap-2 rounded-[22px] bg-surface p-6">
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <Link href={`/world?date=${date}`} className="font-semibold hover:text-accent">
                {formatBriefingDate(date)}
              </Link>
              <span className="rounded-full bg-alt px-2.5 py-0.5 text-xs font-semibold">
                {issue.trend === "new" ? "새 이슈" : TREND_LABEL[issue.trend]}
              </span>
              <span className="text-xs text-ink-3">중요도 {issue.severity}</span>
            </span>
            <p className="text-[15px] leading-[1.6]">{issue.what}</p>
            <p className="text-[15px] leading-[1.6] text-ink-2">{issue.why}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export default async function WorldPage({ searchParams }: PageProps<"/world">) {
  const sp = await searchParams;
  const issueKey = one(sp.issue);
  if (issueKey && /^[a-z0-9-]{1,60}$/.test(issueKey)) return <IssueView issueKey={issueKey} />;

  const date = isDate(one(sp.date)) ? one(sp.date) : undefined;
  const region = WORLD_REGIONS.find((r) => r === one(sp.region));
  const type = WORLD_TYPES.find((t) => t === one(sp.type));
  const [day, days] = await Promise.all([getWorldDay(date), listWorldDays(30)]);
  const articles = day ? await getWorldArticles(day.date) : [];
  const q = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { date: day?.date, region, type, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/world?${p}`;
  };

  // 최근 14개 정리에서 이어지는 이슈: key 마다 가장 최근 모습과 다룬 날 수
  const recent = new Map<string, { issue: WorldIssue; last: string; count: number }>();
  for (const d of days.slice(0, 14)) {
    for (const i of d.world.issues) {
      const r = recent.get(i.key);
      if (r) r.count++;
      else recent.set(i.key, { issue: i, last: d.date, count: 1 });
    }
  }
  const running = [...recent.values()].filter((r) => r.count >= 2).sort((a, b) => b.last.localeCompare(a.last) || b.count - a.count);
  const shownArticles = articles.filter((a) => !region || a.tags?.region === region).filter((a) => !type || a.category === type);

  return (
    <>
      <Section>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-3">날짜</p>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {days.slice(0, 14).map((d) => (
              <Link
                key={d.date}
                href={q({ date: d.date })}
                aria-current={d.date === day?.date ? "page" : undefined}
                className={`flex min-h-8 flex-none items-center gap-1.5 rounded-full px-3 py-1 text-sm whitespace-nowrap ${d.date === day?.date ? "bg-ink font-semibold text-bg" : "bg-alt text-ink-2 hover:bg-line"}`}
                title={`위험 ${RISK_LABEL[d.world.risk]} · 이슈 ${d.world.issues.length}개`}
              >
                <span className={`h-2 w-2 rounded-full ${RISK_DOT[d.world.risk]}`} aria-hidden />
                {d.date.slice(5).replace("-", "/")}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {chip(q({ region: undefined }), "전체 지역", !region)}
            {WORLD_REGIONS.map((r) => chip(q({ region: r }), REGION_LABEL[r], region === r))}
          </div>
          <div className="flex flex-wrap gap-2">
            {chip(q({ type: undefined }), "전체 유형", !type)}
            {WORLD_TYPES.map((t) => chip(q({ type: t }), TYPE_LABEL[t], type === t))}
          </div>
        </div>
        <WorldSection day={day} region={region} type={type} title="세계." />
      </Section>

      {running.length > 0 && (
        <Section alt>
          <SectionHeader eyebrow="최근 14일" title="이어지는 이슈." description="이틀 이상 다룬 이슈입니다. 눌러서 날짜별 흐름을 보세요." />
          <ul className="rounded-[28px] bg-surface px-2 py-2">
            {running.map(({ issue, last, count }) => (
              <li key={issue.key} className="border-b border-line last:border-b-0">
                <Link href={`/world?issue=${encodeURIComponent(issue.key)}`} className="group flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[20px] px-5 py-4 hover:bg-alt">
                  <span className="text-xs font-semibold text-ink-3">{REGION_LABEL[issue.region]}</span>
                  <span className="font-semibold group-hover:text-accent">{issue.title}</span>
                  <span className="text-sm text-ink-3">
                    {count}일 · 마지막 {last.slice(5).replace("-", "/")} · {issue.trend === "new" ? "새 이슈" : TREND_LABEL[issue.trend]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {shownArticles.length > 0 && (
        <Section>
          <SectionHeader eyebrow={`기사 ${shownArticles.length}건`} title="그날의 기사." />
          <div className="flex flex-col gap-6">
            {WORLD_REGIONS.map((r) => {
              const list = shownArticles.filter((a) => (a.tags?.region ?? "global") === r);
              if (list.length === 0) return null;
              return (
                <div key={r} className="rounded-[28px] bg-surface p-6 sm:p-8">
                  <h3 className="mb-2 text-[19px] font-semibold">{REGION_LABEL[r]}</h3>
                  {list.map((a) => (
                    <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="group flex flex-col gap-1 border-t border-line py-3 first:border-t-0">
                      <span className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                        <span className="rounded-full bg-alt px-2.5 py-0.5 font-semibold text-ink">{TYPE_LABEL[a.category]}</span>
                        {a.importance >= 3 && <span className="font-semibold text-eyebrow">핵심</span>}
                        <span>
                          {formatKst(a.published_at)} · {a.source ?? "출처 미상"}
                          {a.lang === "en" && " · 영문"}
                        </span>
                      </span>
                      <span className="text-[15px] leading-[1.45] font-semibold group-hover:text-accent">{a.title_ko || a.title}</span>
                      {a.summary_ko && <span className="text-sm text-ink-2">{a.summary_ko}</span>}
                    </a>
                  ))}
                </div>
              );
            })}
          </div>
        </Section>
      )}
    </>
  );
}
