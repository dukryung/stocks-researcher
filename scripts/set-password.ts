// 사이트 로그인 비밀번호 정하기·바꾸기: npm run auth:set-password
// 입력은 화면에 보이지 않는다. 바꾸면 로그인 쿠키 서명 키도 새로 만들어 모든 기기가 다시 로그인해야 한다.

import { randomBytes } from "node:crypto";
import { hashPassword } from "../lib/auth";
import { getPool } from "../lib/db";

// 입력을 화면에 찍지 않고 한 줄 읽기
function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    let value = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (c === "\u0003") {
          process.stdout.write("\n취소했습니다\n");
          process.exit(1);
        }
        if (c === "\u007f" || c === "\b") value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const pw = await askHidden("새 비밀번호 (10자 이상): ");
  if (pw.length < 10) throw new Error("10자 이상으로 정해 주세요");
  if ((await askHidden("한 번 더: ")) !== pw) throw new Error("두 번 입력한 비밀번호가 다릅니다");
  await getPool().query(
    `INSERT INTO app_auth (id, password_hash, session_secret) VALUES (1, $1, $2)
     ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, session_secret = EXCLUDED.session_secret, updated_at = now()`,
    [await hashPassword(pw), randomBytes(32).toString("base64url")],
  );
  console.log("비밀번호를 저장했습니다. 30초 안에 사이트에 반영되고, 모든 기기는 다시 로그인해야 합니다.");
  await getPool().end();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await getPool().end();
  process.exit(1);
});
