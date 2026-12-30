import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { hasSession } from "@/lib/auth";
import { logout } from "./login/actions";
import "./globals.css";

export const metadata: Metadata = {
  title: "모닝 브리핑",
  description: "관심 기업의 MOU·투자·CEO 발언과 주가, 매크로 시황을 매일 아침 정리",
  // 아이폰 '홈 화면에 추가': 전체 화면, 상태 표시줄은 페이지 위에 겹쳐서(헤더가 안전 영역만큼 내려간다)
  appleWebApp: { capable: true, title: "모닝 브리핑", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

const NAV = [
  { href: "/#principles", label: "원칙" },
  { href: "/#macro", label: "시황" },
  { href: "/#world", label: "세계" },
  { href: "/#trends", label: "흐름" },
  { href: "/#prices", label: "주가" },
  { href: "/#briefing", label: "브리핑" },
  { href: "/chart", label: "차트" },
  { href: "/journal", label: "일기" },
  { href: "/briefings", label: "지난 브리핑" },
];

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const authed = await hasSession().catch(() => false);
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">
        <header className="sticky top-0 z-20 border-b border-line bg-[var(--nav-bg)] pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-[1.8]">
          <nav
            aria-label="주요 메뉴"
            className="mx-auto flex min-h-12 max-w-[1024px] flex-wrap items-center justify-between gap-x-6 px-6"
          >
            <Link href="/" className="py-3 text-[17px] font-semibold tracking-[-0.02em]">
              모닝 브리핑
            </Link>
            {/* 휴대폰에서는 둘째 줄에 한 줄로 두고 가로로 넘긴다 */}
            <div className="order-last -mx-6 flex w-[calc(100%+3rem)] gap-x-6 overflow-x-auto px-6 text-[13px] whitespace-nowrap sm:order-none sm:mx-0 sm:w-auto sm:gap-x-7 sm:overflow-visible sm:px-0">

              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="py-3 text-ink-2 hover:text-ink">
                  {n.label}
                </Link>
              ))}
            </div>
            <span className="flex items-center gap-4">
              <Link href="/principles" className="py-3 text-[13px] text-accent hover:underline">
                원칙 편집
              </Link>
              {authed && (
                <form action={logout}>
                  <button type="submit" className="py-3 text-[13px] text-ink-3 hover:text-ink">
                    로그아웃
                  </button>
                </form>
              )}
            </span>
          </nav>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t border-line-strong bg-alt px-6 pt-8 pb-[max(3rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-[1024px] flex-wrap justify-between gap-4 text-xs text-ink-3">
            <span>매일 09:00 자동 수집 · 분류와 요약은 Claude · 투자 판단은 나의 원칙으로.</span>
            <span className="flex gap-5">
              <Link href="/briefings" className="text-ink-2 hover:underline">
                지난 브리핑
              </Link>
              <Link href="/principles" className="text-ink-2 hover:underline">
                원칙 편집
              </Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
