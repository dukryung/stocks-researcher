@AGENTS.md

# stocks-researcher

로컬 Mac 에서만 쓰는 모닝 브리핑 사이트. 구조와 실행 방법은 `README.md`.

## 브랜치 · 병합
- `main` 은 보호 브랜치: 작업 브랜치에서 커밋 → push → GitHub PR → CI 통과 → PR 병합. `main` 에 직접 push 하지 않는다.
- 이 프로젝트에서는 커밋·push·PR 병합까지 Claude 가 한다. 배포(실행 중인 사이트에 반영:
  원래 폴더에서 `git pull` 후 `./scripts/launchd/install.sh`)는 사람이 한다.
- PR 전에 `reviewer` 서브에이전트로 `origin/main` 기준 검토하고, 지적이 없을 때까지 고친 뒤 위험도를 PR 설명에 적는다.

## 실행 중인 서비스
- launchd 작업 두 개가 이 체크아웃을 기준으로 돈다: `com.stocks-researcher.web`(`next start`, 127.0.0.1:3100),
  `com.stocks-researcher.collect`(매일 08:30 `npm run collect`). 등록·갱신은 `./scripts/launchd/install.sh`.
- 웹서버가 이 폴더의 `.next` 로 돌기 때문에 `next build` 를 직접 돌리면 실행 중인 사이트가 바뀐다.
  코드 변경을 사이트에 반영할 때는 `install.sh`(빌드 + 재시작)를 쓴다. 하네스 검사(CHECKS)에도 빌드를 넣지 않는다.

## 비밀값 · 데이터
- `.env.local` 에는 `DATABASE_URL` 만 있다. 읽지 않는다. 키 목록은 `.env.example`.
- DB 스키마는 마이그레이션 도구 없이 `db/schema.sql` 하나로 관리한다. 바꿀 때는 `IF NOT EXISTS` /
  `ADD COLUMN IF NOT EXISTS` 처럼 여러 번 실행해도 안전하게 덧붙이고 `npm run db:init`.
- `principles`(투자 원칙)는 사용자가 직접 입력한 데이터다. 화면·저장 로직을 시험할 때는 실제 DB 대신
  복사본(`createdb stocks_researcher_test` + `pg_dump | psql`)을 쓰고 끝나면 지운다.
  원칙 저장이 "전체 삭제 후 화면 순서대로 다시 삽입"(한 트랜잭션)인 것은 의도된 설계다.
- 로그인: `proxy.ts` 가 모든 화면·요청을 막고, 서버 액션은 안에서 `hasSession()`/`requireSession()`(lib/auth.ts)으로
  다시 확인한다. 새 서버 액션도 반드시 이 확인을 넣는다. `app_auth`(비밀번호 해시·세션 서명 키)는 읽거나 출력하지 않는다.
  밖에서는 Tailscale(`tailscale serve`, 내 기기만)로만 접속한다 — README '로그인 · 밖에서 접속'.

## 수집 · 외부 API
- 분류·요약은 Anthropic API 키가 아니라 로그인된 `claude` CLI(구독)를 `lib/claude.ts` 로 호출한다.
  여기서 붙이는 `STOCKS_COLLECT_LOOP=1` 은 하네스가 수집 세션을 개발 세션으로 기록·검사하지 않게 하는 표시다.
- 수집을 시험할 때는 `npm run collect -- --only=<기업 id 또는 macro>` 로 범위를 좁혀 구독 사용량을 아낀다.
- 네이버·Sina 시세 API 는 비공식이고 네이버 연결이 자주 끊긴다. 새 시세 호출도 `lib/http.ts`
  (재시도, 동시 4개 제한, 실패 시 직전 값)를 거친다.
- 가격·지표 같은 숫자는 코드가 계산하고, Claude 는 분류·요약·해석만 한다.

## 하네스 (claude-harness)
- 설정: `.claude/harness.conf`. 키트 갱신은 `~/Projects/claude-harness/install.sh <이 저장소>`.
- 작업을 마친 답변은 첫 문장에 무엇을 했는지 한 문장으로 쓴다 (대시보드 제목).
