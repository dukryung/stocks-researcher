import type { FlowNode } from "@/lib/journal";

// AI 가 뽑은 생각의 흐름(원인 → 결과 → 행동)을 단계별 칸으로 그린다.
// 단계 = 시작 노드에서의 가장 긴 경로. 들어오는 연결이 있으면 칸 아래 '← 무엇에서' 로 적어 연결을 빠짐없이 보인다.

const KIND: Record<FlowNode["kind"], { label: string; cls: string }> = {
  cause: { label: "원인", cls: "bg-alt" },
  effect: { label: "결과", cls: "bg-alt" },
  action: { label: "행동", cls: "bg-accent-soft" },
  risk: { label: "걱정", cls: "bg-mood-off-soft" },
};

function layers(nodes: FlowNode[], edges: { from: string; to: string }[]): FlowNode[][] {
  const ids = new Set(nodes.map((n) => n.id));
  const valid = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  // 가장 긴 경로 (순환이 있어도 끝나도록 노드 수만큼만 반복)
  for (let i = 0; i < nodes.length; i++) {
    let changed = false;
    for (const e of valid) {
      const d = (depth.get(e.from) ?? 0) + 1;
      if (d > (depth.get(e.to) ?? 0) && d < nodes.length) {
        depth.set(e.to, d);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const out: FlowNode[][] = [];
  for (const n of nodes) (out[depth.get(n.id) ?? 0] ??= []).push(n);
  return out.filter(Boolean);
}

export default function FlowDiagram({ nodes: raw, edges }: { nodes: FlowNode[]; edges: { from: string; to: string }[] }) {
  // AI 가 같은 id 를 두 번 주면 처음 것만 쓴다
  const nodes = raw.filter((n, i) => raw.findIndex((m) => m.id === n.id) === i);
  if (nodes.length === 0) return <p className="text-sm text-ink-3">정리할 생각의 흐름이 없습니다.</p>;
  const label = new Map(nodes.map((n) => [n.id, n.label]));
  const incoming = (id: string) => edges.filter((e) => e.to === id && label.has(e.from)).map((e) => label.get(e.from)!);
  const cols = layers(nodes, edges);

  return (
    <ol className="flex flex-col items-stretch gap-2 md:flex-row md:items-center" aria-label="생각의 흐름">
      {cols.map((col, i) => (
        <li key={i} className="flex flex-col items-stretch gap-2 md:flex-1 md:flex-row md:items-center">
          {i > 0 && (
            <span className="self-center text-xl text-ink-3" aria-hidden>
              <span className="md:hidden">↓</span>
              <span className="hidden md:inline">→</span>
            </span>
          )}
          <div className="flex flex-1 flex-col gap-2">
            {col.map((n) => {
              const from = incoming(n.id);
              return (
                <div key={n.id} className={`rounded-[14px] px-4 py-3 ${KIND[n.kind].cls}`}>
                  <span className="text-[11px] font-semibold text-ink-3">{KIND[n.kind].label}</span>
                  <p className="text-[15px] leading-[1.4] font-semibold">{n.label}</p>
                  {from.length > 0 && <p className="mt-0.5 text-xs text-ink-3">← {from.join(", ")}</p>}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}
