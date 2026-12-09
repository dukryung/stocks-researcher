import Link from "next/link";
import { COMPANIES } from "@/lib/companies";
import { changeClass, formatAsOf, formatPct, formatPrice } from "@/lib/format";
import type { Quote } from "@/lib/quotes";

const STATUS_LABEL: Record<string, string> = { OPEN: "장중", CLOSE: "마감", PREOPEN: "개장 전" };
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3.5";

export default function PriceGrid({ quotes }: { quotes: Record<string, Quote | null> }) {
  return (
    <div className={GRID}>
      {COMPANIES.map((c) => {
        const q = quotes[c.id];
        return (
          <Link
            key={c.id}
            href={`/company/${c.id}`}
            className="group flex min-h-[148px] flex-col gap-3.5 rounded-[22px] bg-alt p-[22px] transition-transform hover:scale-[1.015]"
          >
            <span className="flex flex-col gap-0.5">
              <span className="truncate text-[17px] font-semibold tracking-[-0.02em] group-hover:text-accent">{c.nameKo}</span>
              <span className="text-xs text-ink-3">
                {c.ticker} · {c.market}
              </span>
            </span>
            {q ? (
              <span className="mt-auto flex flex-col gap-0.5 tabular-nums">
                <span className="text-[22px] font-semibold tracking-[-0.02em]">{formatPrice(q.price, q.currency)}</span>
                <span className={`text-sm font-medium ${changeClass(q.changePct)}`}>{formatPct(q.changePct)}</span>
                <span className="text-[11px] text-ink-3">
                  {STATUS_LABEL[q.marketStatus] ?? ""} {formatAsOf(q.asOf)}
                  {q.stale && " · 지연"}
                </span>
              </span>
            ) : (
              <span className="mt-auto text-sm text-ink-3">시세를 불러오지 못했습니다</span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

export function PriceGridSkeleton() {
  return (
    <div className={GRID} aria-busy="true">
      {COMPANIES.map((c) => (
        <div key={c.id} className="flex min-h-[148px] flex-col gap-0.5 rounded-[22px] bg-alt p-[22px]">
          <span className="truncate text-[17px] font-semibold tracking-[-0.02em]">{c.nameKo}</span>
          <span className="text-xs text-ink-3">
            {c.ticker} · {c.market}
          </span>
          <span className="mt-auto text-sm text-ink-3">불러오는 중…</span>
        </div>
      ))}
    </div>
  );
}
