# stocks-researcher — 모닝 브리핑

관심 기업 16곳의 **MOU·제휴 / 투자·M&A / CEO 발언** 뉴스와 **매크로 이슈**를 매일 아침 09:00에 수집해 한국어로 요약하고,
현재 주가·매크로 지표와 **나의 투자 원칙**을 한 화면에 보여주는 로컬 웹사이트.

- 메인(`/`): 투자 원칙 → 오늘의 매크로 시황 → 오늘의 세계(정치·지정학) → 올해의 흐름(TradingView 처럼 시간축을 공유하는 창 5개: 금리·물가·고용 % / 신규 실업수당 청구 / 나스닥 100 지수 / S&P 500 지수 / 유가 WTI·브렌트, 십자선·기간 동기화, 금리 결정 표시) → 16개 기업 주가 → 오늘의 핵심 요약 → 카테고리별 기사·기업별 요약
- `/principles`: 투자 원칙 추가·수정·삭제·순서 변경
- `/journal`: Daily 투자 일기 (자유 서술, 하루 한 편). "정리하기"를 누르면 Claude 가 생각의 흐름·요약·원칙 점검·확인할 것을
  정리하고, 일기 속 주장을 그날 시황(지표 변화·20거래일 주가 흐름·시장 분위기)과 코드로 대조한다. 달력·나 vs 시장 추이로 돌아보기
- `/world`: 오늘의 세계 — 미국·중국·한국·일본·유럽·남미(+기타 글로벌) 순으로 정치·지정학 핵심 이슈, 위험 온도(코드 규칙),
  이슈 옆 그날 지표·주가 변화, 며칠째 이어지는 이슈와 흐름(`?issue=`), 날짜·지역·유형 필터, 그날 기사.
  지난 며칠 채우기: `npm run world:backfill -- --days=3`
- `/briefings`: 지난 브리핑 보관함
- `/company/[id]`: 기업별 주가 차트(1·3·6개월) + 최근 30일 소식
- `/chart/[id]`: TradingView 식 캔들 차트 (즐겨찾기 탭: 앤트로픽·엔비디아·마이크론·스페이스X·인텔·오라클·구글·아마존·메타 — `lib/chart-shared.ts` CHART_CONFIG. 위 검색창(`/`·⌘K)으로 미국·한국 주식·ETF 아무거나 열 수 있다 — 네이버 자동완성, 차트 주소는 네이버 코드 예: `/chart/TSLA.O`, `/chart/005930`). 캔들·거래량·이동평균·볼린저 밴드(20, 2σ)·실시간 갱신, 직접 그리기(수평선·추세선·구간·텍스트),
  명령창에 지시하면 Claude 가 작도 (가격은 Claude 가 고른 기준 — 고가·저가·고점·공모가 ± % — 을 코드가 계산),
  공모가선, 고점 입력 → 분할매수 가격선, 투자 일기에서 언급한 날 표시

## 구조

```
[launchd 09:00] npm run collect
   ├─ Google News RSS 검색 (기업별 영어·한국어, MOU·투자 키워드 + 경영진 이름)
   ├─ Google News RSS 검색 (매크로: 연준·금리, 물가·고용, 관세·유가, 증시, 환율)
   ├─ Google News RSS 검색 (세계: 지역별 정치·지정학 14개 검색어) → 분류(유형·지역·영향 경로·중요도) → 핵심 이슈 정리
   ├─ 처음 보는 기사만 claude CLI(구독 로그인)로 분류 + 한국어 요약
   ├─ 주가·매크로 지표 스냅샷 + "오늘의 핵심" + "오늘의 매크로 시황" 생성
   └─ Postgres(stocks_researcher) 저장
[launchd 상시] npm start → http://127.0.0.1:3100
```

| 데이터 | 출처 |
|---|---|
| 뉴스 | Google News RSS (키 불필요) |
| 분류·요약 | `claude -p` 헤드리스 호출 — Anthropic API 키 대신 Claude 구독 사용 |
| 주가 (미국·한국), 매크로 지표 | 네이버 증권 공개 API (국내는 polling 호스트 우선) |
| 주가 (CXMT, 상하이) | Sina 금융 |
| 올해의 흐름 (물가·고용·금리·나스닥 100·S&P 500) | FRED 공개 CSV (키 불필요, 6시간 캐시) — `lib/econ.ts` |

## 처음 설치

필요한 것: Node 20+, Homebrew Postgres, 로그인된 `claude` CLI.

```bash
npm install
createdb stocks_researcher
cp .env.example .env.local        # DATABASE_URL 확인
npm run db:init                   # 스키마 적용 (여러 번 실행해도 안전)
npm run collect                   # 첫 브리핑 생성 (약 3~5분)
./scripts/launchd/install.sh      # 09:00 자동 수집 + 웹서버 상시 실행 등록
```

이후 브라우저에서 http://127.0.0.1:3100 을 엽니다.

- 지금 바로 다시 수집: `launchctl kickstart gui/$(id -u)/com.stocks-researcher.collect`
- 로그: `logs/collect.log`, `logs/collect.err.log`, `logs/web.log`
- 해제: `./scripts/launchd/uninstall.sh`
- 코드를 바꾼 뒤에는 `./scripts/launchd/install.sh` 를 다시 실행하면 빌드 후 재시작된다.

Mac이 09:00에 잠자기 상태였다면 깨어난 직후 수집이 실행된다. 수집은 5분 안팎 걸린다.
잠자기 중에도 제시간에 돌게 하려면 `sudo pmset repeat wakeorpoweron MTWRFSU 08:55:00` 으로 자동 깨우기를 설정한다.
시간을 바꾸려면 `scripts/launchd/com.stocks-researcher.collect.plist` 의 Hour·Minute 을 고친 뒤 `./scripts/launchd/install.sh`.

## 수집 옵션

```bash
npm run collect -- --since-hours=48      # 최근 48시간 기사 대상 (기본: 최근 72시간, 이미 분류한 기사는 건너뜀)
npm run collect -- --only=nvidia,amd     # 일부 기업만
npm run collect -- --only=macro          # 매크로 시황만
```

같은 날 다시 실행하면 새 기사만 추가로 분류하고 핵심 요약·주가를 갱신한다.

## 로그인 · 밖에서 접속 (Tailscale) · 홈 화면 앱

### 1. 비밀번호 정하기 (한 번)
```bash
npm run auth:set-password      # 입력은 화면에 안 보인다. 10자 이상. 바꾸면 모든 기기가 다시 로그인한다
```
비밀번호를 정하기 전에는 사이트가 로그인 화면만 보여준다. 로그인은 기기마다 30일 유지되고, 10분에 5번 틀리면 10분 동안 막힌다.
화면 오른쪽 위 '로그아웃'으로 그 기기만 로그아웃한다.
**휴대폰을 잃어버렸거나 비밀번호가 새었다면** Mac 에서 `npm run auth:set-password` 로 비밀번호를 바꾼다 — 모든 기기의 로그인이 풀린다.

### 2. Tailscale (내 기기끼리만 보이는 사설망)
인터넷에 공개하지 않고, Tailscale 에 로그인한 **내 기기에서만** 접속한다.

1. Mac 과 휴대폰에 Tailscale 설치 → **같은 계정**으로 로그인. 그 계정(구글·애플)에는 2단계 인증을 켠다
2. **최신 버전 유지** (2026년 10월 Tailworm 취약점은 1.104.4 에서 수정): Mac 에서 `tailscale set --auto-update`
3. **Tailscale SSH 는 켜지 않는다** (`tailscale up --ssh` 쓰지 않기)
4. Mac 에서 사이트를 내 사설망에만 HTTPS 로 연다:
   ```bash
   tailscale serve --bg 3100        # 끄기: tailscale serve --https=443 off   · 확인: tailscale serve status
   ```
   휴대폰에서 `https://<Mac 이름>.<tailnet 이름>.ts.net` 으로 접속 (`tailscale serve status` 에 나오는 주소).
   `tailscale funnel` 은 인터넷 전체에 공개하는 기능이니 **쓰지 않는다**.
5. 관리 화면(login.tailscale.com) → Access controls 에서 기본 '모두 허용' 대신 **내 기기끼리 443 만** 허용:
   ```json
   {
     "acls": [{ "action": "accept", "src": ["autogroup:member"], "dst": ["autogroup:self:443"] }],
     "ssh": []
   }
   ```
   다른 사람과 기기를 공유하지 않는다 (Share 기능 쓰지 않기).
6. Mac 이 잠자면 접속이 끊긴다: 시스템 설정 → 배터리(에너지) → '디스플레이가 꺼져도 자동으로 잠자기 방지'

### 3. 휴대폰 홈 화면에 추가 (앱처럼 쓰기)
- 아이폰: Safari 로 위 주소 열기 → 공유 → **홈 화면에 추가**
- 안드로이드: Chrome 으로 열기 → 메뉴 → **홈 화면에 추가** (또는 앱 설치)

주소창 없이 전체 화면으로 열린다. 사이트를 고치면 홈 화면 앱에도 바로 반영된다.

## 기업 추가·수정

`lib/companies.ts` 배열만 고치면 된다. 기업마다 주가 코드, Google News 검색어, CEO 발언 검색용 경영진 이름을 지정한다.
매크로 지표는 `lib/macro.ts` 의 `MACRO_INDICATORS`, 매크로 검색어는 `lib/news.ts` 의 `MACRO_QUERIES` 에서 바꾼다.

FOMC 금리 결정은 FRED 에 하루쯤 늦게 반영된다. 발표 직후 그래프에 넣으려면 `lib/econ.ts` 의 `FOMC_DECISIONS` 에
`{ announced, effective, lower, upper }` 를 추가한다. FRED 가 그 날짜를 반영하면 자동으로 FRED 값을 쓴다.

## 알려진 한계

- 요약은 **기사 헤드라인 기반**이다. Google News RSS는 본문을 주지 않으므로 세부 내용은 원문 링크에서 확인한다.
- 네이버·Sina 주가 API는 비공식이라 응답 형식이 바뀌면 `lib/quotes.ts`를 고쳐야 한다.
- 웹서버는 `127.0.0.1`에만 열린다. 밖에서는 아래 Tailscale 로만 접속하고, 모든 화면·저장은 비밀번호 로그인이 필요하다.
