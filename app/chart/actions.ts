"use server";

import { BB_PERIODS, DRAWING_COLORS, type ChartSettings, type Drawing, type DrawingColor } from "@/lib/chart-shared";
import {
  deleteDrawings,
  getSettings,
  insertDrawing,
  listDrawings,
  runChartCommand,
  saveSettings,
  updateDrawingData,
  validDrawing,
  type CommandResult,
} from "@/lib/chart";
import { hasSession, requireSession } from "@/lib/auth";
import { fetchLiveCandle, type Candle } from "@/lib/quotes";
import { resolveChartCompany, searchSymbols, type SymbolHit } from "@/lib/symbols";

// 모든 동작은 바뀐 뒤의 그림 목록(과 설정)을 돌려줘 화면이 바로 맞춘다.
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

async function company(id: string) {
  const c = typeof id === "string" ? await resolveChartCompany(id) : null;
  if (!c) throw new Error("차트를 지원하지 않는 종목입니다");
  return c;
}

// 로그인 확인(proxy.ts 에 더한 이중 확인) 후 실행하고, 오류는 메시지로 돌려준다
async function guard<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    await requireSession();
    return { ok: true, value: await fn() };
  } catch (e) {
    console.error("[chart]", e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function addDrawing(companyId: string, data: unknown, color: string, label: string): Promise<Result<Drawing[]>> {
  return guard(async () => {
    const c = await company(companyId);
    const d = validDrawing(data);
    if (!d) throw new Error("그림 형식이 올바르지 않습니다");
    await insertDrawing(c.id, {
      data: d,
      color: DRAWING_COLORS.includes(color as DrawingColor) ? (color as DrawingColor) : "accent",
      label: label.trim().slice(0, 40) || null,
    });
    return listDrawings(c.id);
  });
}

export async function moveDrawing(companyId: string, id: number, data: unknown): Promise<Result<Drawing[]>> {
  return guard(async () => {
    const c = await company(companyId);
    const d = validDrawing(data);
    if (!Number.isInteger(id) || !d) throw new Error("그림 형식이 올바르지 않습니다");
    if (!(await updateDrawingData(c.id, id, d))) throw new Error("그림을 찾지 못했습니다 (다른 곳에서 지웠을 수 있습니다)");
    return listDrawings(c.id);
  });
}

export async function removeDrawings(companyId: string, target: { id: number } | { scope: "ai" | "all" }): Promise<Result<Drawing[]>> {
  return guard(async () => {
    const c = await company(companyId);
    if ("id" in target ? !Number.isInteger(target.id) : target.scope !== "ai" && target.scope !== "all") {
      throw new Error("삭제 대상이 올바르지 않습니다");
    }
    await deleteDrawings(c.id, target);
    return listDrawings(c.id);
  });
}

export async function saveChartSettings(companyId: string, peak: number | null, steps: number[]): Promise<Result<ChartSettings>> {
  return guard(async () => {
    const c = await company(companyId);
    if (peak !== null && !(Number.isFinite(peak) && peak > 0 && peak < 1e9)) throw new Error("고점은 0보다 큰 숫자여야 합니다");
    const clean = [...new Set(steps.filter((s) => Number.isFinite(s) && s > 0 && s < 100))].sort((a, b) => a - b).slice(0, 8);
    if (clean.length === 0) throw new Error("분할매수 단계는 0~100 사이 % 를 하나 이상 넣어 주세요");
    const s = { peak, steps: clean };
    await saveSettings(c.id, s);
    return s;
  });
}

export async function runCommand(
  companyId: string,
  command: string,
  bbPeriod: number,
): Promise<Result<{ result: CommandResult; drawings: Drawing[]; settings: ChartSettings }>> {
  return guard(async () => {
    const c = await company(companyId);
    const text = command.trim();
    if (!text) throw new Error("명령을 입력해 주세요");
    if (text.length > 500) throw new Error("명령은 500자까지입니다");
    const period = (BB_PERIODS as readonly number[]).includes(bbPeriod) ? bbPeriod : BB_PERIODS[1];
    const result = await runChartCommand(c, text, { bbPeriod: period });
    const [drawings, settings] = await Promise.all([listDrawings(c.id), getSettings(c.id)]);
    return { result, drawings, settings };
  });
}

export async function liveCandle(companyId: string): Promise<Candle | null> {
  try {
    await requireSession();
    return await fetchLiveCandle(await company(companyId));
  } catch (e) {
    console.error("[chart] live:", e);
    return null;
  }
}

// 종목 검색 (차트 상단 검색창)
export async function findSymbols(query: string): Promise<SymbolHit[]> {
  if (!(await hasSession())) return [];
  return typeof query === "string" ? searchSymbols(query) : [];
}
