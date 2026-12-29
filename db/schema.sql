-- 여러 번 실행해도 안전하다 (npm run db:init).

CREATE TABLE IF NOT EXISTS principles (
  id         SERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 수집한 모든 기사. (url, company_id) 가 중복 방지 키라 이미 본 기사는 다음 날 다시 분류하지 않는다.
-- 한 기사가 두 기업에 걸치면(예: 엔비디아의 메타 투자) 기업별로 한 행씩 저장된다.
CREATE TABLE IF NOT EXISTS articles (
  id            SERIAL PRIMARY KEY,
  url           TEXT NOT NULL,
  company_id    TEXT NOT NULL,
  title         TEXT NOT NULL,
  source        TEXT,
  lang          TEXT NOT NULL,
  published_at  TIMESTAMPTZ NOT NULL,
  -- mou | investment | ceo | other | irrelevant | duplicate
  category      TEXT NOT NULL,
  importance    SMALLINT NOT NULL DEFAULT 1,
  title_ko      TEXT,
  summary_ko    TEXT,
  briefing_date DATE NOT NULL,
  collected_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (url, company_id)
);
CREATE INDEX IF NOT EXISTS articles_briefing_idx ON articles (briefing_date, company_id);
CREATE INDEX IF NOT EXISTS articles_company_idx ON articles (company_id, published_at DESC);

CREATE TABLE IF NOT EXISTS briefings (
  date              DATE PRIMARY KEY,
  -- 오늘의 핵심 (전체 요약 몇 줄)
  headline_ko       TEXT NOT NULL,
  -- { [company_id]: "기업별 한두 문장 요약" }
  company_summaries JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- { [company_id]: { price, changePct, currency, asOf } } — 브리핑 시점 주가
  prices            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 오늘의 매크로 시황 { mood, mood_reason, bullets[], watch[], indicators{} } (lib/macro.ts MacroSummary)
-- 매크로 기사는 articles 에 company_id = 'macro' 로 저장한다.
ALTER TABLE briefings ADD COLUMN IF NOT EXISTS macro JSONB;

-- Daily 투자 일기: 하루 한 편, 자유 서술. 사용자가 직접 쓴 데이터다.
CREATE TABLE IF NOT EXISTS journal_entries (
  date       DATE PRIMARY KEY,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "정리하기" 를 눌렀을 때만 만들어지는 AI 정리. body_hash 로 어떤 본문을 정리했는지 기억해,
-- 그 뒤 일기를 고치면 '다시 정리하기' 를 띄운다.
CREATE TABLE IF NOT EXISTS journal_analyses (
  date         DATE PRIMARY KEY REFERENCES journal_entries(date) ON DELETE CASCADE,
  status       TEXT NOT NULL,          -- pending | done | error
  body_hash    TEXT NOT NULL,
  result       JSONB,                  -- lib/journal.ts JournalAnalysis
  error        TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ
);

-- 차트 위 그림 (직접 그렸거나 AI 명령으로 그린 것). data 에는 코드가 확정한 좌표(날짜·가격)만 담는다.
--   hline {price} · trend {a:{date,price}, b:{date,price}, extend} · zone {top,bottom,from,to} · text {date,price,text}
CREATE TABLE IF NOT EXISTS chart_drawings (
  id         BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind       TEXT NOT NULL,                -- hline | trend | zone | text
  data       JSONB NOT NULL,
  label      TEXT,
  color      TEXT NOT NULL DEFAULT 'accent', -- accent | up | down | warn
  source     TEXT NOT NULL DEFAULT 'user',   -- user | ai
  prompt     TEXT,                         -- AI 가 그린 경우 그때의 명령
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chart_drawings_company ON chart_drawings (company_id, id);

-- 종목별 차트 설정: 사용자가 입력한 고점과 분할매수 단계(고점 대비 하락 %, 예: [10, 20, 30]).
CREATE TABLE IF NOT EXISTS chart_settings (
  company_id TEXT PRIMARY KEY,
  peak       DOUBLE PRECISION,
  steps      JSONB NOT NULL DEFAULT '[10, 20, 30]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "오늘의 세계" (정치·지정학). 기사는 company_id = 'world', category = 유형(conflict·trade·politics·diplomacy·policy),
-- tags = {region, impacts[]}. 하루 정리(핵심 이슈·위험 온도·이슈 추적)는 briefings.world (lib/world.ts WorldSummary).
ALTER TABLE articles ADD COLUMN IF NOT EXISTS tags JSONB;
ALTER TABLE briefings ADD COLUMN IF NOT EXISTS world JSONB;

-- 사이트 로그인 (한 줄만). 비밀번호는 scrypt 해시, session_secret 은 로그인 쿠키 서명 키.
-- 설정·변경: npm run auth:set-password (바꾸면 서명 키도 새로 만들어 모든 기기가 로그아웃된다)
CREATE TABLE IF NOT EXISTS app_auth (
  id             INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash  TEXT NOT NULL,
  session_secret TEXT NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
