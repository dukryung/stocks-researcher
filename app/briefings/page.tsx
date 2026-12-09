import Link from "next/link";
import { Section, SectionHeader } from "@/components/ui";
import { formatLongDate } from "@/lib/format";
import { listBriefings } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function BriefingsPage() {
  const briefings = await listBriefings();

  return (
    <Section alt className="min-h-[70vh]">
      <SectionHeader eyebrow={`${briefings.length}일치 보관`} title="지난 브리핑." />
      {briefings.length === 0 ? (
        <p className="rounded-[28px] bg-surface p-10 text-[17px] text-ink-2">저장된 브리핑이 없습니다.</p>
      ) : (
        <ul className="rounded-[28px] bg-surface px-2 py-2">
          {briefings.map((b) => (
            <li key={b.date} className="border-b border-line last:border-b-0">
              <Link href={`/briefings/${b.date}`} className="group flex items-start gap-6 rounded-[20px] px-6 py-6 hover:bg-alt">
                <span className="flex flex-1 flex-col gap-1.5">
                  <span className="text-[21px] font-semibold tracking-[-0.02em] group-hover:text-accent">
                    {formatLongDate(b.date)}
                  </span>
                  <span className="line-clamp-2 text-[15px] leading-[1.55] text-ink-2">{b.headline_ko.split("\n")[0]}</span>
                </span>
                <span className="flex-none pt-1.5 text-sm text-ink-3">기사 {b.article_count}건 ›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
