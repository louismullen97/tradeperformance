/**
 * Database migrations, applied in order by migrate() the first time each Worker instance touches the database.
 * Never edit one that has run on a real database; add the next one instead.
 */
export const MIGRATIONS: string[] = [
  `
-- Tradelens' own database (Cloudflare D1 / SQLite).
--
-- Six fixed record types share one shape:
--   id          made in the browser (UUID), so a record logged offline already has its id
--   user_id     on every row from day one
--   version     goes up by one on each save; a save carrying an older version is rejected
--   seq         from users.seq at each save; "what changed since N" is "seq > N" on every table
--   deleted_at  a tombstone, so other devices learn about deletes through the same sync
--   notion_id   the Notion page it was imported from; re-running the import matches on this
--   props       custom property values as JSON: {"<property_defs.id>": value}
-- Page bodies, property definitions and images sit in their own tables.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE,
  name        TEXT,
  seq         INTEGER NOT NULL DEFAULT 0,          -- last change number handed out
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  name TEXT NOT NULL,
  balance REAL, currency TEXT, risk_percentage REAL, target_r REAL,
  props TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE trades (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  status TEXT NOT NULL DEFAULT 'taken' CHECK (status IN ('taken', 'missed', 'backtest', 'open')),
  trade_date TEXT NOT NULL,                        -- YYYY-MM-DD
  entry_time TEXT,                                 -- HH:MM, for session and duration
  exit_time TEXT,
  currency_pair TEXT NOT NULL,
  setup TEXT NOT NULL DEFAULT '',
  direction TEXT CHECK (direction IN ('long', 'short')),
  timeframe TEXT,
  risk_percentage REAL NOT NULL DEFAULT 0,
  result_r REAL NOT NULL DEFAULT 0,
  profit_loss_percentage REAL NOT NULL DEFAULT 0,
  potential_r REAL,
  account_id TEXT REFERENCES accounts(id),
  test_id TEXT,                                    -- backtest project (a Lab test)
  review_status TEXT,
  import_hash TEXT,                                -- what the last Notion import wrote, so unchanged trades are skipped
  props TEXT NOT NULL DEFAULT '{}'                 -- tags, ratings and any property the user adds
);

CREATE TABLE moments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  logged_at TEXT NOT NULL,                         -- ISO date-time
  type TEXT NOT NULL,
  title TEXT, currency_pair TEXT, setup TEXT,
  outcome TEXT, outcome_r REAL,
  trade_id TEXT REFERENCES trades(id),             -- the trade it became
  props TEXT NOT NULL DEFAULT '{}'                 -- emotions, thoughts, updates, ...
);

CREATE TABLE playbook (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  setup TEXT NOT NULL,                             -- one row per setup, plus the main rules row
  is_main_rules INTEGER NOT NULL DEFAULT 0,
  plan_tags TEXT NOT NULL DEFAULT '[]',
  props TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE daily_log (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  day TEXT NOT NULL,                               -- YYYY-MM-DD, one row per day
  performance_score REAL, flow_score REAL,
  props TEXT NOT NULL DEFAULT '{}',                -- wins, mistakes, lesson, checklist, ...
  UNIQUE (user_id, day)
);

CREATE TABLE plans (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  period TEXT NOT NULL CHECK (period IN ('week', 'month', 'quarter')),
  start_date TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',                -- [{text, status, evidence}]
  reflection TEXT NOT NULL DEFAULT '{}',
  published_url TEXT,
  props TEXT NOT NULL DEFAULT '{}',
  UNIQUE (user_id, period, start_date)
);

-- Custom properties: what each one is, so Analyse can read its kind instead of guessing from names.
CREATE TABLE property_defs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  record_type TEXT NOT NULL CHECK (record_type IN ('accounts', 'trades', 'moments', 'playbook', 'daily_log', 'plans')),
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('select', 'multi_select', 'number', 'checkbox', 'date', 'text', 'url', 'files')),
  kind TEXT CHECK (kind IN ('technical', 'psychology', 'behaviour', 'review', 'context')),
  options TEXT NOT NULL DEFAULT '[]',              -- [{name, colour, tone: 'good'|'bad'|null}]
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, record_type, name)
);

-- Page bodies: one block document per record (BlockNote JSON), plus plain text for search.
CREATE TABLE bodies (
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, updated_at TEXT NOT NULL,
  doc TEXT NOT NULL DEFAULT '[]',
  text TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (record_type, record_id)
);

-- Images live in R2 under r2_key; blocks and file properties point at images.id, so links never expire.
CREATE TABLE images (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  seq INTEGER NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT,
  r2_key TEXT NOT NULL, content_type TEXT NOT NULL, bytes INTEGER NOT NULL, width INTEGER, height INTEGER,
  notion_url TEXT                                  -- where it was copied from on import
);

CREATE INDEX trades_by_date ON trades (user_id, trade_date);
CREATE INDEX trades_by_setup ON trades (user_id, setup);
CREATE INDEX trades_by_notion ON trades (user_id, notion_id);
CREATE INDEX moments_by_time ON moments (user_id, logged_at);
CREATE INDEX trades_seq ON trades (user_id, seq);
CREATE INDEX moments_seq ON moments (user_id, seq);
CREATE INDEX playbook_seq ON playbook (user_id, seq);
CREATE INDEX daily_log_seq ON daily_log (user_id, seq);
CREATE INDEX plans_seq ON plans (user_id, seq);
CREATE INDEX accounts_seq ON accounts (user_id, seq);
CREATE INDEX property_defs_seq ON property_defs (user_id, seq);
CREATE INDEX bodies_seq ON bodies (user_id, seq);
CREATE INDEX images_seq ON images (user_id, seq);
`,
  `
-- Accounts: Google sign-in, and one-time email codes (only a hash is kept; a code lives 10 minutes and allows 5 tries).
ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX users_by_google ON users (google_sub);
CREATE TABLE login_codes (
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,                    -- ms since 1970
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX login_codes_by_email ON login_codes (email, created_at);
`,
  `
-- Pages (Lab › Pages) and lessons (Lab › Knowledge): a title, a type you name (Webinar, Trade recap, ...) and a
-- BlockNote body. Lesson fields (stage, setup, rule, ...) sit in props. kind 'body' is the formatted notes of
-- another record (id "<type>:<record id>", e.g. "trade:notion:ds:p1"), whose plain text stays on that record.
CREATE TABLE pages (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, notion_id TEXT,
  kind TEXT NOT NULL DEFAULT 'page' CHECK (kind IN ('page', 'lesson', 'body')),
  title TEXT NOT NULL DEFAULT '',
  type TEXT,
  day TEXT NOT NULL,                               -- YYYY-MM-DD
  doc TEXT NOT NULL DEFAULT '[]',
  text TEXT NOT NULL DEFAULT '',                   -- plain text of doc, for search
  props TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX pages_seq ON pages (user_id, seq);
`,
  `
-- Knowledge clips: a short video (media_id → images) with its title, tags (trade tag names, JSON), note and source.
CREATE TABLE clips (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  kind TEXT NOT NULL DEFAULT 'video',
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT '{}',                -- {label, day}
  day TEXT NOT NULL,                               -- YYYY-MM-DD captured
  media_id TEXT, poster_id TEXT,
  duration REAL NOT NULL DEFAULT 0,                -- seconds
  page_id TEXT,
  props TEXT NOT NULL DEFAULT '{}'                 -- e.g. {trim: [start, end]} for an added video
);
CREATE INDEX clips_seq ON clips (user_id, seq);
`,
];
