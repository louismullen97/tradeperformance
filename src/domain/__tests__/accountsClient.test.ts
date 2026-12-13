import { describe, expect, it } from 'vitest';
import { CsvConnector, parseCsv } from '../../sources/csv/csvConnector';
import { switchUser } from '../account/viewer';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

describe('CSV import', () => {
  it('reads quotes, commas and line breaks inside quotes, and other separators', () => {
    expect(parseCsv('Date,Pair,Notes\r\n2026-12-01,EURUSD,"Waited, then ""clean"" entry\nsecond line"\n\n')).toEqual([
      ['Date', 'Pair', 'Notes'],
      ['2026-12-01', 'EURUSD', 'Waited, then "clean" entry\nsecond line'],
    ]);
    expect(parseCsv('﻿Date;R\n01/12/2026;1,5')).toEqual([['Date', 'R'], ['01/12/2026', '1,5']]);
  });

  it('turns a file into a dataset with typed columns', async () => {
    const csv = new CsvConnector(new MemStorage());
    const id = csv.addFile('My journal.csv', 'Date,Pair,R,Tags\n2026-12-01,EURUSD,2,"Patient, A+"\n2026-12-02,GBPUSD,-1,\n');
    expect(await csv.listDatasets()).toMatchObject([{ id, name: 'My journal', recordCount: 2, kind: 'csv' }]);
    const schema = await csv.getSchema(id);
    expect(schema.properties.map((p) => [p.name, p.type])).toEqual([['Date', 'text'], ['Pair', 'text'], ['R', 'number'], ['Tags', 'text']]);
    const [first, second] = await csv.fetchRecords(id);
    expect(first.values).toMatchObject({ c2: { kind: 'number', number: 2 }, c3: { kind: 'text', text: 'Patient, A+' } });
    expect(second.values.c3).toEqual({ kind: 'empty' });
    expect(() => csv.addFile('x.csv', 'just one line')).toThrow(/header row/);
    // Two uploads of the same file get different ids, so trades never collide across accounts.
    expect(csv.addFile('My journal.csv', 'Date,R\n2026-12-01,1')).not.toBe(id);
  });
});

describe('switching accounts in one browser', () => {
  it("moves the previous account's data aside and brings the next one's back", () => {
    const s = new MemStorage();
    s.setItem('tradelens.trades.v1', '["owner trade"]');
    s.setItem('tradelens.theme', 'dark');
    expect(switchUser('owner', s)).toBe('switched'); // first run with accounts: the data was the owner's all along
    expect(s.getItem('tradelens.trades.v1')).toBe('["owner trade"]');

    switchUser('ann', s);
    expect(s.getItem('tradelens.trades.v1')).toBeNull();
    expect(s.getItem('tradelens.theme')).toBe('dark');
    s.setItem('tradelens.trades.v1', '["ann trade"]');

    switchUser('owner', s);
    expect(s.getItem('tradelens.trades.v1')).toBe('["owner trade"]');
    switchUser('ann', s);
    expect(s.getItem('tradelens.trades.v1')).toBe('["ann trade"]');
    expect(switchUser('ann', s)).toBe('same');
  });
});
