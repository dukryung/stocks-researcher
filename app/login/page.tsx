import LoginForm from "@/components/LoginForm";
import { getAuthConfig } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const configured = !!(await getAuthConfig());

  return (
    <section className="mx-auto flex min-h-[70vh] max-w-[1024px] flex-col items-center justify-center gap-6 px-6 py-20">
      <h1 className="text-[clamp(32px,4.4vw,48px)] font-bold tracking-[-0.03em]">모닝 브리핑.</h1>
      {configured ? (
        <LoginForm next={next} />
      ) : (
        <div className="flex max-w-md flex-col gap-3 rounded-[22px] bg-surface p-6 text-[15px] leading-[1.6]">
          <p className="font-semibold">아직 비밀번호가 없습니다.</p>
          <p className="text-ink-2">
            사이트를 실행하는 Mac 의 터미널에서 프로젝트 폴더로 가서 아래 명령으로 비밀번호를 정한 뒤 이 화면을 새로고침하세요.
          </p>
          <code className="rounded-[10px] bg-alt px-3 py-2">npm run auth:set-password</code>
        </div>
      )}
    </section>
  );
}
