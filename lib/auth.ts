// 사이트 로그인 (밖에서 Tailscale 로 접속할 때를 위한 두 번째 자물쇠).
// - 비밀번호: scrypt 해시로 DB(app_auth)에 저장. 설정·변경은 Mac 터미널에서 npm run auth:set-password
// - 세션: "만료시각.서명" 쿠키 (HMAC-SHA256, 서명 키도 app_auth). 비밀번호를 바꾸면 키도 바뀌어 모든 기기가 로그아웃된다
// - proxy.ts 가 페이지·요청 앞에서 막고, 저장·삭제 서버 액션은 requireSession() 으로 한 번 더 확인한다

import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getPool } from "./db";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = "sr_session";
export const SESSION_DAYS = 30;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, saltHex, hashHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// 설정 (30초 캐시: 요청마다 DB 를 읽지 않게. 비밀번호를 바꾸면 길어야 30초 뒤 반영)
interface AuthConfig {
  passwordHash: string;
  secret: string;
}
let cached: { at: number; config: AuthConfig | null } | null = null;

export async function getAuthConfig(): Promise<AuthConfig | null> {
  if (cached && Date.now() - cached.at < 30_000) return cached.config;
  const { rows } = await getPool().query<{ password_hash: string; session_secret: string }>(
    "SELECT password_hash, session_secret FROM app_auth WHERE id = 1",
  );
  const config = rows[0] ? { passwordHash: rows[0].password_hash, secret: rows[0].session_secret } : null;
  cached = { at: Date.now(), config };
  return config;
}

const sign = (secret: string, exp: number) => createHmac("sha256", secret).update(`v1.${exp}`).digest("base64url");

export function createSessionToken(secret: string): { token: string; maxAge: number } {
  const maxAge = SESSION_DAYS * 86_400;
  const exp = Math.floor(Date.now() / 1000) + maxAge;
  return { token: `${exp}.${sign(secret, exp)}`, maxAge };
}

export function verifySessionToken(token: string | undefined, secret: string): boolean {
  if (!token) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || !sig || exp < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(secret, exp));
  const actual = Buffer.from(sig);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function isValidSession(token: string | undefined): Promise<boolean> {
  const config = await getAuthConfig();
  return !!config && verifySessionToken(token, config.secret);
}

// 서버 액션 안에서 부른다 (proxy 를 지나쳐 들어온 요청도 막기 위한 이중 확인).
export async function hasSession(): Promise<boolean> {
  const { cookies } = await import("next/headers");
  return isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export const LOGIN_REQUIRED = "로그인이 필요합니다. 새로고침해서 다시 로그인해 주세요.";

export async function requireSession() {
  if (!(await hasSession())) throw new Error(LOGIN_REQUIRED);
}

// 로그인 시도 제한 (메모리, 서버 재시작 시 초기화)
// - 같은 곳에서 10분에 5번 틀리면 10분 동안 막는다
// - 밖(Tailscale 을 거친 요청)에서 온 실패는 모두 합쳐 10분에 10번이면 밖 전체를 막는다.
//   x-forwarded-for 는 보내는 쪽이 꾸밀 수 있어 '곳'마다 세는 것만으로는 우회되기 때문이다.
//   Mac 에서 바로 연 요청("local", 이 헤더 없음)은 따로 세므로 밖의 공격으로 Mac 에서 못 들어가는 일은 없다.
const WINDOW_MS = 10 * 60_000;
const MAX_FAILS = 5;
const MAX_REMOTE_FAILS = 10;
const REMOTE = "*remote";
const fails = new Map<string, { count: number; first: number }>();

// 접속한 곳: 프록시(tailscale serve)가 마지막에 붙인 주소. 헤더가 없으면 Mac 에서 바로 연 요청
export function clientKey(forwardedFor: string | null): string {
  return forwardedFor?.split(",").at(-1)?.trim() || "local";
}

function remaining(key: string, max: number): number {
  const f = fails.get(key);
  if (!f) return 0;
  if (Date.now() - f.first > WINDOW_MS) {
    fails.delete(key);
    return 0;
  }
  return f.count >= max ? Math.ceil((f.first + WINDOW_MS - Date.now()) / 60_000) : 0;
}

// 막혀 있으면 남은 분, 아니면 0
export function loginBlocked(key: string): number {
  return Math.max(remaining(key, MAX_FAILS), key === "local" ? 0 : remaining(REMOTE, MAX_REMOTE_FAILS));
}

function bump(key: string) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > WINDOW_MS) fails.set(key, { count: 1, first: Date.now() });
  else f.count++;
}

// 비밀번호를 검증하기 전에 시도를 먼저 센다 (검증은 비동기라, 나중에 세면 동시에 보낸 요청이 모두 제한을 지나간다).
// 막혀 있으면 남은 분을 돌려주고 세지 않는다.
export function beginLoginAttempt(key: string): number {
  const wait = loginBlocked(key);
  if (wait) return wait;
  bump(key);
  if (key !== "local") bump(REMOTE);
  return 0;
}

// 맞았으면 그곳의 기록을 지우고, 밖 전체 카운터에서 이번 시도 1번을 되돌린다
export function loginSucceeded(key: string) {
  fails.delete(key);
  const r = fails.get(REMOTE);
  if (key !== "local" && r) r.count = Math.max(0, r.count - 1);
}
