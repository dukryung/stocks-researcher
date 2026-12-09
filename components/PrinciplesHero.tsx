import Link from "next/link";
import { formatLongDate, todayKst } from "@/lib/format";
import type { Principle } from "@/lib/queries";

// 메인 첫 화면: "투자하기 전에, 원칙부터." + 원칙 카드.
// 원칙 본문의 모양에 따라 표시를 바꾼다.
//   - 본문 없음                       → 큰 인용 카드 (가로 전체)
//   - 여러 줄이 모두 "라벨 -> 내용"    → 국면별 카드 (상승/조정/하락 색)
//   - 한 줄이 "A -> B -> C ..."       → 단계 목록
//   - 그 밖                           → 문단

type Shape =
  | { kind: "quote" }
  | { kind: "rules"; rules: { label: string; text: string }[] }
  | { kind: "steps"; steps: string[] }
  | { kind: "text"; text: string };

const ARROW = /\s*(?:->|→)\s*/;

function shapeOf(body: string): Shape {
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { kind: "quote" };
  if (lines.length >= 2 && lines.every((l) => ARROW.test(l))) {
    return {
      kind: "rules",
      rules: lines.map((l) => {
        const [label, ...rest] = l.split(ARROW);
        return { label, text: rest.join(" → ") };
      }),
    };
  }
  if (lines.length === 1) {
    const steps = lines[0].split(ARROW).filter(Boolean);
    if (steps.length >= 3) return { kind: "steps", steps };
  }
  return { kind: "text", text: body };
}

function ruleTone(label: string): string {
  if (/상승/.test(label)) return "text-mood-on";
  if (/조정/.test(label)) return "text-mood-off";
  if (/하락/.test(label)) return "text-down";
  return "text-ink-3";
}

function NumberBadge({ n, large = false }: { n: number; large?: boolean }) {
  return (
    <span
      className={`flex flex-none items-center justify-center rounded-full bg-ink font-semibold text-bg ${
        large ? "h-10 w-10 text-[17px]" : "h-8 w-8 text-[15px]"
      }`}
    >
      {n}
    </span>
  );
}

function PrincipleCard({ principle, n }: { principle: Principle; n: number }) {
  const shape = shapeOf(principle.body);

  if (shape.kind === "quote") {
    return (
      <div className="flex w-full items-start gap-6 rounded-[28px] bg-alt px-8 py-10 sm:px-14 sm:py-12">
        <NumberBadge n={n} large />
        <p className="text-[clamp(22px,2.4vw,32px)] leading-[1.35] font-semibold tracking-[-0.02em]">{principle.title}</p>
      </div>
    );
  }

  return (
    <article className="flex min-w-0 flex-[1_1_420px] flex-col gap-6 rounded-[28px] bg-alt p-8 sm:p-10">
      <div className="flex items-center gap-3.5">
        <NumberBadge n={n} />
        <h2 className="text-2xl font-semibold tracking-[-0.02em]">{principle.title}</h2>
      </div>
      {shape.kind === "rules" && (
        <div className="flex flex-col gap-3">
          {shape.rules.map((r, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-[18px] bg-surface px-5 py-4">
              <span className={`text-[13px] font-semibold ${ruleTone(r.label)}`}>{r.label}</span>
              <span className="text-base leading-[1.55]">{r.text}</span>
            </div>
          ))}
        </div>
      )}
      {shape.kind === "steps" && (
        <ol className="flex flex-col gap-2.5">
          {shape.steps.map((s, i) => (
            <li key={i} className="flex items-center gap-3.5 rounded-[14px] bg-surface px-[18px] py-3.5">
              <span className="w-5 flex-none text-[13px] font-semibold text-ink-3">{i + 1}</span>
              <span className="text-base leading-[1.45]">{s}</span>
            </li>
          ))}
        </ol>
      )}
      {shape.kind === "text" && <p className="text-base leading-[1.6] whitespace-pre-line text-ink-2">{shape.text}</p>}
    </article>
  );
}

export default function PrinciplesHero({ principles }: { principles: Principle[] }) {
  return (
    <section id="principles" className="bg-bg px-6 pt-24 pb-20 sm:pt-28 sm:pb-26">
      <div className="mx-auto flex max-w-[1024px] flex-col gap-14">
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="text-[17px] font-semibold text-eyebrow">{formatLongDate(todayKst())} · 모닝 브리핑</p>
          <h1 className="text-[clamp(40px,5.6vw,72px)] leading-[1.05] font-bold tracking-[-0.03em]">
            투자하기 전에, 원칙부터.
          </h1>
          <p className="max-w-[640px] text-[21px] leading-[1.45] text-ink-3">
            오늘의 시장을 보기 전에 내가 정한 규칙을 먼저 읽습니다.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-6">
            <Link
              href="/principles"
              className="inline-flex min-h-11 items-center rounded-full bg-accent-fill px-[22px] text-[17px] text-white hover:opacity-90"
            >
              원칙 편집하기
            </Link>
            <Link href="#briefing" className="text-[17px] text-accent hover:underline">
              오늘의 핵심 보기 ›
            </Link>
          </div>
        </div>

        {principles.length === 0 ? (
          <div className="rounded-[28px] bg-alt px-8 py-12 text-center text-[17px] text-ink-2">
            아직 원칙이 없습니다. 매일 아침 되새길 원칙을{" "}
            <Link href="/principles" className="text-accent hover:underline">
              추가하세요 ›
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap gap-6">
            {principles.map((p, i) => (
              <PrincipleCard key={p.id} principle={p} n={i + 1} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
