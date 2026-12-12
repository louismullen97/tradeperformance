// Phase 0 load test: the draft schema with 5,000 trades in SQLite (what D1 runs).
// Usage: node scripts/phase0-load.mjs [count]. Times are local query cost only; D1 adds network time per request.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const N = Number(process.argv[2] ?? 5000);
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));

const PAIRS = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'EURJPY', 'GBPJPY', 'NZDCHF', 'USDCAD'];
const SETUPS = ['3 Touch', '2 Touch', 'V-Shape', 'Insurance Entry', 'Failed Long'];
const TAGS = ['Patient', 'Inline with HTF Trend', 'SL placement', 'Early entry', 'Felt calm', 'Fear of losing', 'FOMO entry', 'Moved stop'];
const pick = (a, i) => a[(i * 7919) % a.length];
const now = () => new Date().toISOString();
const time = (label, fn, runs = 1) => {
  fn(); // warm up
  const t = performance.now();
  for (let i = 0; i < runs; i++) fn();
  const ms = (performance.now() - t) / runs;
  results.push([label, ms]);
  return ms;
};
const results = [];

db.prepare("INSERT INTO users (id, seq) VALUES ('u1', 0)").run();
const nextSeq = db.prepare("UPDATE users SET seq = seq + 1 WHERE id = 'u1' RETURNING seq");
const insTrade = db.prepare(`INSERT INTO trades (id, user_id, seq, created_at, updated_at, notion_id, status, trade_date, currency_pair, setup, direction, risk_percentage, result_r, profit_loss_percentage, props)
  VALUES (?, 'u1', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.25, ?, ?, ?)`);
const insBody = db.prepare("INSERT INTO bodies (record_type, record_id, user_id, seq, updated_at, doc, text) VALUES ('trades', ?, 'u1', ?, ?, ?, ?)");
const ids = [];
const body = (i) => {
  const text = `Entry on the third touch of the daily level. Waited for the close, then entered on the retest. Trade ${i}.`;
  const doc = JSON.stringify([
    { id: randomUUID(), type: 'heading', props: { level: 3 }, content: [{ type: 'text', text: 'Before', styles: {} }], children: [] },
    { id: randomUUID(), type: 'paragraph', props: {}, content: [{ type: 'text', text, styles: {} }], children: [] },
    { id: randomUUID(), type: 'image', props: { url: `img:${randomUUID()}`, caption: 'Entry' }, children: [] },
    { id: randomUUID(), type: 'bulletListItem', props: {}, content: [{ type: 'text', text: 'Followed the plan', styles: {} }], children: [] },
  ]);
  return [doc, text];
};

const loadMs = time('Import 5,000 trades with bodies (one transaction)', () => {
  db.exec('DELETE FROM trades; DELETE FROM bodies;');
  ids.length = 0;
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    const id = randomUUID(), seq = nextSeq.get().seq, at = now();
    const d = new Date(Date.UTC(2022, 0, 1) + (i % 1460) * 86400000).toISOString().slice(0, 10);
    const r = ((i * 37) % 7) - 2 + ((i % 3) * 0.4);
    const tags = { positive_tags: [pick(TAGS, i), pick(TAGS, i + 3)], psychology: [pick(TAGS, i + 5)] };
    insTrade.run(id, seq, at, at, `notion-${i}`, ['taken', 'taken', 'missed', 'backtest'][i % 4], d, pick(PAIRS, i), pick(SETUPS, i + 1), i % 2 ? 'long' : 'short', r, r * 0.25, JSON.stringify(tags));
    const [doc, text] = body(i);
    insBody.run(id, seq, at, doc, text);
    ids.push(id);
  }
  db.exec('COMMIT');
});

const all = db.prepare("SELECT * FROM trades WHERE user_id = 'u1' AND deleted_at IS NULL ORDER BY trade_date DESC");
let rows;
time('Open the app: read every trade', () => { rows = all.all(); rows.forEach((t) => (t.props = JSON.parse(t.props))); }, 20);
const bytes = JSON.stringify(rows).length;

const since = db.prepare(`SELECT 'trades' AS t, id, seq FROM trades WHERE user_id = ? AND seq > ?
  UNION ALL SELECT 'bodies', record_id, seq FROM bodies WHERE user_id = ? AND seq > ?
  UNION ALL SELECT 'moments', id, seq FROM moments WHERE user_id = ? AND seq > ?
  UNION ALL SELECT 'daily_log', id, seq FROM daily_log WHERE user_id = ? AND seq > ? ORDER BY seq`);
const maxSeq = db.prepare("SELECT seq FROM users WHERE id = 'u1'").get().seq;
time('"What changed since?" (last 20 changes, all tables)', () => since.all('u1', maxSeq - 20, 'u1', maxSeq - 20, 'u1', maxSeq - 20, 'u1', maxSeq - 20), 200);

// A save carries the version it was loaded at; 0 rows changed means someone saved in between.
const save = db.prepare("UPDATE trades SET result_r = ?, version = version + 1, seq = ?, updated_at = ? WHERE id = ? AND user_id = 'u1' AND version = ?");
const ver = db.prepare('SELECT version FROM trades WHERE id = ?');
time('Save one trade with the version check', () => { const id = ids[(Math.random() * N) | 0]; save.run(1.5, nextSeq.get().seq, now(), id, ver.get(id).version); }, 200);
const id0 = ids[0], v0 = ver.get(id0).version;
save.run(2, nextSeq.get().seq, now(), id0, v0);
const stale = save.run(3, nextSeq.get().seq, now(), id0, v0).changes;
if (stale !== 0) throw new Error('A stale save went through');

const bodyGet = db.prepare("SELECT doc FROM bodies WHERE record_type = 'trades' AND record_id = ?");
time('Open one trade page body', () => JSON.parse(bodyGet.get(ids[(Math.random() * N) | 0]).doc), 500);
const search = db.prepare("SELECT record_id FROM bodies WHERE user_id = 'u1' AND text LIKE ? LIMIT 50");
time('Search page text (LIKE, no index)', () => search.all('%retest. Trade 49%'), 20);
const bySetup = db.prepare(`SELECT setup, COUNT(*) n, ROUND(AVG(result_r), 2) avg_r, ROUND(SUM(result_r), 2) net_r
  FROM trades WHERE user_id = 'u1' AND status = 'taken' AND deleted_at IS NULL GROUP BY setup`);
time('Setup summary in SQL', () => bySetup.all(), 50);
const byTag = db.prepare(`SELECT j.value AS tag, COUNT(*) n, ROUND(AVG(result_r), 2) avg_r
  FROM trades, json_each(trades.props, '$.positive_tags') j WHERE user_id = 'u1' GROUP BY j.value`);
time('Tag summary from props JSON', () => byTag.all(), 20);

const pages = db.prepare('PRAGMA page_count').get().page_count * db.prepare('PRAGMA page_size').get().page_size;
console.log(`\n${N.toLocaleString()} trades · database ${(pages / 1e6).toFixed(1)} MB · all trades as JSON ${(bytes / 1e6).toFixed(1)} MB (before gzip)\n`);
for (const [label, ms] of results) console.log(`${ms < 1 ? ms.toFixed(2) : ms.toFixed(0).padStart(4)} ms  ${label}`);
console.log(`\nStale save rejected: yes. Import rate: ${Math.round(N / (loadMs / 1000)).toLocaleString()} trades/s.`);
