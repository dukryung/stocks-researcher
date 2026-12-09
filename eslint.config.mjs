import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // claude-harness 키트 복사본과 worktree(다른 체크아웃 전체가 들어 있음), 실행 로그
    ".claude/**",
    "logs/**",
  ]),
]);

export default eslintConfig;
