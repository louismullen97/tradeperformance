import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Phase 0: the draft D1 schema applies cleanly and a save carrying an old version is rejected.
describe('database schema draft', () => {
  it('applies, and rejects a stale save', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync('migrations/0001_init.sql', 'utf8'));
    db.exec("INSERT INTO users (id) VALUES ('u1')");
    db.exec("INSERT INTO trades (id, user_id, seq, created_at, updated_at, trade_date, currency_pair) VALUES ('t1', 'u1', 1, '', '', '2026-12-01', 'EURUSD')");
    const save = db.prepare("UPDATE trades SET result_r = ?, version = version + 1 WHERE id = 't1' AND version = ?");
    expect(save.run(2, 1).changes).toBe(1);
    expect(save.run(3, 1).changes).toBe(0);
    expect(() => db.exec("INSERT INTO trades (id, user_id, seq, created_at, updated_at, trade_date, currency_pair, status) VALUES ('t2', 'u1', 2, '', '', '2026-12-01', 'EURUSD', 'maybe')")).toThrow();
  });
});
