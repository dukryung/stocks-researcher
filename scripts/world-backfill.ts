// "오늘의 세계" 지난 며칠 채우기: npm run world:backfill -- --days=3
//   오래된 날부터 하루씩: 그날만 검색(after:/before:, 미국 날짜 기준이라 하루 앞으로)해 그날 브리핑에 넣고, 바로 그날 정리를 만든다
//   (앞날의 이슈에 이어 붙도록). 그날의 지표는 그날 브리핑의 스냅샷
// 브리핑 행이 없는 날은 건너뛴다. 이미 정리가 있는 날도 다시 만든다.

import { getPool } from "../lib/db";
import type { MacroSummary } from "../lib/macro";
import { buildWorldSummary, collectWorldArticles } from "../lib/world-collect";

const kstDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function main() {
  const days = Math.min(7, Math.max(1, Number(process.argv.find((a) => a.startsWith("--days="))?.split("=")[1] ?? 3)));
  const today = kstDate(new Date());
  const first = addDays(today, -(days - 1));
  const dates = Array.from({ length: days }, (_, i) => addDays(first, i));
  console.log(`세계 백필 ${first} ~ ${today}`);

  const pool = getPool();
  for (const date of dates) {
    const { rows } = await pool.query<{ macro: MacroSummary | null }>("SELECT macro FROM briefings WHERE date = $1", [date]);
    // 브리핑 행이 없는 날은 기사도 받지 않는다 (받아 두면 화면에 나올 곳 없이 저장만 된다)
    if (!rows[0]) {
      console.log(`${date}: 브리핑 없음 — 건너뜀`);
      continue;
    }
    // Google 뉴스 날짜 검색은 미국 날짜 기준이라 한국 날짜 D 의 기사는 미국 날짜 D-1 로 검색된다.
    // 게시일(한국 시간)이 그날인 기사만 그날 브리핑에 넣는다
    await collectWorldArticles(
      new Date(`${addDays(date, -1)}T00:00:00+09:00`),
      () => date,
      addDays(date, -1),
      (a) => kstDate(a.publishedAt) === date,
    );
    const world = await buildWorldSummary(date, rows[0].macro?.indicators ?? {});
    if (!world) {
      console.log(`${date}: 정리할 기사 없음`);
      continue;
    }
    await pool.query("UPDATE briefings SET world = $2 WHERE date = $1", [date, world]);
    console.log(`${date}: 이슈 ${world.issues.length}개, 위험 ${world.risk} (${world.issues.map((i) => `${i.region}:${i.key}×${i.days}`).join(", ")})`);
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await getPool().end();
  process.exit(1);
});
