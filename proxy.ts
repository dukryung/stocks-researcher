import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "./lib/auth";

// 모든 페이지·요청 앞에서 로그인을 확인한다. 로그인 화면, 정적 파일, 홈 화면 앱 정보(manifest·아이콘)만 예외.
// 서버 액션은 안에서 requireSession() 으로 한 번 더 확인한다 (proxy 만으로 막지 않는다).
export async function proxy(req: NextRequest) {
  const ok = await isValidSession(req.cookies.get(SESSION_COOKIE)?.value).catch(() => false);
  if (ok) return NextResponse.next();
  // 저장·삭제 같은 요청(서버 액션 POST)은 화면 이동 대신 401
  if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("로그인이 필요합니다", { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|apple-icon).*)"],
};
