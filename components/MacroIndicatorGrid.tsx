import { formatAsOf } from "@/lib/format";
import {
  MACRO_GROUPS,
  MACRO_INDICATORS,
  formatMacroChange,
  formatMacroValue,
  type MacroValue,
} from "@/lib/macro";

const changeClass = (v: MacroValue) => (v.change > 0 ? "text-up" : v.change < 0 ? "text-down" : "text-ink-3");

// missingLabel: 실시간 조회는 '조회 실패', 지난 브리핑은 그때 없던 지표라 '기록 없음'.
export default function MacroIndicatorGrid({
  values,
  missingLabel = "조회 실패",
}: {
  values: Record<string, MacroValue | null>;
  missingLabel?: string;
}) {
  return (
    <div className="flex flex-wrap gap-4">
      {MACRO_GROUPS.map((group) => (
        <div key={group} className="flex min-w-0 flex-[1_1_220px] flex-col rounded-[22px] bg-surface p-6">
          <h3 className="mb-2 text-[13px] font-semibold text-ink-3">{group}</h3>
          <dl>
            {MACRO_INDICATORS.filter((ind) => ind.group === group).map((ind) => {
              const v = values[ind.id];
              return (
                <div key={ind.id} className="flex items-baseline justify-between gap-2 border-t border-line py-2.5">
                  <dt className="text-sm whitespace-nowrap text-ink-2" title={v ? `${formatAsOf(v.asOf)} (현지)` : undefined}>
                    {ind.name}
                    {v?.stale && <span className="text-xs text-ink-3"> · 지연</span>}
                  </dt>
                  {v ? (
                    <dd className="flex flex-col items-end gap-0.5 tabular-nums">
                      <span className="text-[17px] font-semibold">{formatMacroValue(ind, v)}</span>
                      <span className={`text-[13px] font-medium ${changeClass(v)}`}>{formatMacroChange(ind, v)}</span>
                    </dd>
                  ) : (
                    <dd className="text-xs text-ink-3">{missingLabel}</dd>
                  )}
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function MacroIndicatorSkeleton() {
  return (
    <div className="flex flex-wrap gap-4" aria-busy="true">
      {MACRO_GROUPS.map((group) => (
        <div key={group} className="flex min-h-[260px] min-w-0 flex-[1_1_220px] flex-col rounded-[22px] bg-surface p-6">
          <h3 className="mb-2 text-[13px] font-semibold text-ink-3">{group}</h3>
          <p className="text-sm text-ink-3">불러오는 중…</p>
        </div>
      ))}
    </div>
  );
}
