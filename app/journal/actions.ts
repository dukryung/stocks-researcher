"use server";

// 로그인한 경우만 (proxy.ts 에 더해 액션 안에서도 확인한다).

import { after } from "next/server";
import { LOGIN_REQUIRED, hasSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { todayKst } from "@/lib/format";
import { getEntry, hashBody, isDate as isDateFormat, markPending, runAnalysis, saveEntry } from "@/lib/journal";

const MAX_LENGTH = 20000;

// 형식이 맞고 미래가 아닌 날짜만 (오늘 이전 일기는 나중에 써도 된다)
const isDate = (d: string) => isDateFormat(d) && d <= todayKst();

function refresh(date: string) {
  revalidatePath("/");
  revalidatePath("/journal");
  revalidatePath(`/journal/${date}`);
}

export async function saveJournal(date: string, body: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await hasSession())) return { ok: false, error: LOGIN_REQUIRED };
  if (!isDate(date)) return { ok: false, error: "날짜가 올바르지 않습니다." };
  const text = String(body ?? "").trim();
  if (!text) return { ok: false, error: "내용을 적어 주세요." };
  if (text.length > MAX_LENGTH) return { ok: false, error: `${MAX_LENGTH.toLocaleString()}자 이하로 적어 주세요.` };
  await saveEntry(date, text);
  refresh(date);
  return { ok: true };
}

// "정리하기": 저장된 본문을 pending 으로 기록하고, 응답을 보낸 뒤 Claude 분석을 돌린다 (30초~1분).
export async function requestAnalysis(date: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await hasSession())) return { ok: false, error: LOGIN_REQUIRED };
  if (!isDate(date)) return { ok: false, error: "날짜가 올바르지 않습니다." };
  const { entry } = await getEntry(date);
  if (!entry) return { ok: false, error: "먼저 일기를 저장해 주세요." };
  const started = await markPending(date, entry.body);
  if (started) {
    const hash = hashBody(entry.body);
    after(() => runAnalysis(date, hash));
  }
  refresh(date);
  return { ok: true };
}
