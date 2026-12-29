"use client";

import { useActionState } from "react";
import { login, type LoginState } from "@/app/login/actions";

export default function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, null);
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="password" className="text-sm text-ink-2">
        비밀번호
      </label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        autoFocus
        required
        maxLength={200}
        className="min-h-12 rounded-[14px] bg-alt px-4 text-[17px] focus:ring-2 focus:ring-accent-fill focus:outline-none"
      />
      <button type="submit" disabled={pending} className="min-h-12 rounded-full bg-accent-fill text-[17px] font-semibold text-white disabled:opacity-50">
        {pending ? "확인 중…" : "로그인"}
      </button>
      <p role="alert" className="min-h-5 text-sm text-mood-off">
        {state?.error}
      </p>
    </form>
  );
}
