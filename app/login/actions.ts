"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_COOKIE,
  beginLoginAttempt,
  clientKey,
  createSessionToken,
  getAuthConfig,
  loginSucceeded,
  verifyPassword,
} from "@/lib/auth";

export type LoginState = { error: string } | null;

// 로그인 뒤 돌아갈 주소: 이 사이트 안의 경로만 (//다른사이트, /login 은 제외)
const safeNext = (v: unknown) => (typeof v === "string" && /^\/(?!\/)[^\s\\]*$/.test(v) && !v.startsWith("/login") ? v : "/");

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const config = await getAuthConfig();
  if (!config) return { error: "아직 비밀번호가 설정되지 않았습니다. Mac 터미널에서 npm run auth:set-password 를 실행하세요." };

  const h = await headers();
  const who = clientKey(h.get("x-forwarded-for"));
  // 검증 전에 시도를 먼저 센다 (동시 요청으로 제한을 넘지 못하게)
  const wait = beginLoginAttempt(who);
  if (wait) return { error: `시도가 너무 많습니다. ${wait}분 뒤 다시 시도하세요.` };

  const password = form.get("password");
  if (typeof password !== "string" || !password || password.length > 200 || !(await verifyPassword(password, config.passwordHash))) {
    return { error: "비밀번호가 맞지 않습니다." };
  }
  loginSucceeded(who);
  const { token, maxAge } = createSessionToken(config.secret);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // https(Tailscale serve, *.ts.net)로 들어왔으면 https 에서만 보내는 쿠키로
    secure: h.get("x-forwarded-proto") === "https" || (h.get("host") ?? "").split(":")[0].endsWith(".ts.net"),
    path: "/",
    maxAge,
  });
  redirect(safeNext(form.get("next")));
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
