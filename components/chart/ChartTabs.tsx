"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

// 차트 종목 탭. 휴대폰은 한 줄 가로 스크롤이라, 지금 종목 탭이 화면 밖이면 보이게 끌어온다.
export default function ChartTabs({ tabs, active }: { tabs: { id: string; name: string; ticker: string }[]; active: string }) {
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>("[aria-current='page']");
    if (nav && el && (el.offsetLeft < nav.scrollLeft || el.offsetLeft + el.offsetWidth > nav.scrollLeft + nav.clientWidth)) {
      nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
    }
  }, [active]);

  return (
    <nav
      ref={navRef}
      // relative: 탭의 offsetLeft 가 nav 기준이 되도록
      className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      aria-label="차트 종목"
    >
      {tabs.map((t) => {
        const on = t.id === active;
        return (
          <Link
            key={t.id}
            href={`/chart/${t.id}`}
            aria-current={on ? "page" : undefined}
            className={`min-h-9 flex-none rounded-full px-4 py-1.5 text-[15px] whitespace-nowrap ${on ? "bg-ink font-semibold text-bg" : "bg-alt text-ink-2 hover:bg-line"}`}
          >
            {t.name} <span className={on ? "opacity-70" : "text-ink-3"}>{t.ticker}</span>
          </Link>
        );
      })}
    </nav>
  );
}
