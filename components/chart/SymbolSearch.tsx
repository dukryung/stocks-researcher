"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { findSymbols } from "@/app/chart/actions";
import type { SymbolHit } from "@/lib/symbols";

// 트레이딩뷰식 종목 검색: 버튼·'/'·⌘K 로 열고, 입력하면 바로 찾고(0.2초 뒤), ↑↓ Enter 로 고른다.
// 빈 칸이면 최근 본 종목(이 브라우저에만 저장)을 보여준다.
const RECENT_KEY = "chart-recent-symbols";
const RECENT_MAX = 8;

function readRecent(): SymbolHit[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export default function SymbolSearch({ current }: { current: SymbolHit }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SymbolHit[]>([]);
  const [recent, setRecent] = useState<SymbolHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  // 지금 보는 종목을 최근 목록 맨 앞에
  useEffect(() => {
    try {
      const next = [current, ...readRecent().filter((r) => r.id !== current.id)].slice(0, RECENT_MAX);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // 저장소를 못 쓰면 최근 목록 없이
    }
  }, [current]);

  const show = (v: boolean) => {
    if (v) {
      setRecent(readRecent().filter((r) => r.id !== current.id));
      setQuery("");
      setHits([]);
      setActive(0);
    }
    setOpen(v);
  };

  // '/' 또는 ⌘K·Ctrl+K 로 열기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || e.target.isContentEditable);
      if ((e.key === "/" && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        show(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // show 는 매 렌더 새로 만들어지지만 current 만 쓰면 된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.id]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const onChange = (v: string) => {
    setQuery(v);
    setActive(0);
    const q = v.trim();
    const my = ++seq.current;
    if (!q) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setTimeout(async () => {
      if (my !== seq.current) return; // 그 사이 더 입력했으면 버린다
      const r = await findSymbols(q).catch(() => []);
      if (my !== seq.current) return;
      setHits(r);
      setLoading(false);
    }, 200);
  };

  const list = query.trim() ? hits : recent;
  const go = (h: SymbolHit) => {
    setOpen(false);
    if (h.id !== current.id) router.push(`/chart/${encodeURIComponent(h.id)}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => show(true)}
        className="flex min-h-11 w-full max-w-md items-center gap-3 rounded-full bg-alt px-5 text-left text-[15px] text-ink-3 hover:bg-line"
        aria-haspopup="dialog"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="flex-none">
          <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <span className="flex-1 truncate">종목 검색 — 테슬라, AAPL, 005930</span>
        <kbd className="hidden rounded border border-line px-1.5 text-xs sm:inline">/</kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[10vh]"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-label="종목 검색" className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-[22px] bg-surface shadow-2xl">
            <div className="flex items-center gap-3 border-b border-line px-5">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="flex-none text-ink-3">
                <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                  else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((a) => Math.min(a + 1, list.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((a) => Math.max(a - 1, 0));
                  } else if (e.key === "Enter" && !e.nativeEvent.isComposing && list[active]) {
                    e.preventDefault();
                    go(list[active]);
                  }
                }}
                maxLength={40}
                placeholder="종목명, 티커, 종목코드"
                aria-label="종목 검색어"
                aria-controls="symbol-results"
                aria-activedescendant={list[active] ? `sym-${list[active].id}` : undefined}
                className="min-h-14 flex-1 bg-transparent text-[17px] placeholder:text-ink-3 focus:outline-none"
              />
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-ink-3 hover:text-ink">
                닫기
              </button>
            </div>
            <ul id="symbol-results" role="listbox" className="overflow-y-auto py-2">
              {!query.trim() && list.length > 0 && <li className="px-5 py-1.5 text-xs text-ink-3">최근 본 종목</li>}
              {list.map((h, i) => (
                <li
                  key={h.id}
                  id={`sym-${h.id}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h)}
                  className={`flex cursor-pointer items-center gap-3 px-5 py-2.5 ${i === active ? "bg-alt" : ""}`}
                >
                  <span className="w-20 flex-none truncate font-semibold tabular-nums">{h.ticker}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {h.name}
                    {h.tracked && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">관심 기업</span>}
                  </span>
                  <span className="flex-none text-xs text-ink-3">
                    {h.exchange} · {h.nation}
                  </span>
                </li>
              ))}
              {query.trim() && !loading && list.length === 0 && <li className="px-5 py-6 text-center text-sm text-ink-3">찾는 종목이 없습니다</li>}
              {loading && list.length === 0 && <li className="px-5 py-6 text-center text-sm text-ink-3">찾는 중…</li>}
              {!query.trim() && list.length === 0 && (
                <li className="px-5 py-6 text-center text-sm text-ink-3">미국·한국 주식과 ETF 를 찾을 수 있습니다</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
