import type { ReactNode } from "react";

// 페이지 공통 조각: 섹션(흰색/연회색 교차), 섹션 머리말.

export function Section({
  id,
  alt = false,
  children,
  className = "",
}: {
  id?: string;
  alt?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`px-6 py-20 sm:py-26 ${alt ? "bg-alt" : "bg-bg"} ${className}`}>
      <div className="mx-auto flex max-w-[1024px] flex-col gap-10">{children}</div>
    </section>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  aside,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-3">
        {eyebrow && <p className="text-[17px] font-semibold text-ink-3">{eyebrow}</p>}
        <h2 className="text-[clamp(36px,4.4vw,56px)] leading-[1.07] font-bold tracking-[-0.03em]">{title}</h2>
        {description && <p className="max-w-[760px] text-[19px] leading-[1.5] text-ink-2">{description}</p>}
      </div>
      {aside}
    </div>
  );
}
