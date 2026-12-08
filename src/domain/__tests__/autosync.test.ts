import { describe, expect, it } from 'vitest';
import { autoSync } from '../centre/sync';
import { InMemoryMappingRepository } from '../mapping/repository';
import type { DataSourceConnector } from '../source/types';

const connector = {
  listDatasets: async () => [],
} as unknown as DataSourceConnector;
const services = {
  connector,
  mappings: new InMemoryMappingRepository(),
  targets: [],
};
const edits = (states: string[]) => ({
  flushed: 0,
  async flush() {
    this.flushed++;
  },
  pending: () => states.map((state) => ({ state })),
});

describe('syncing the Trading Centre when the app opens', () => {
  it('skips when it synced in the last few minutes', async () => {
    const e = edits([]);
    expect(
      await autoSync(services, e, {
        now: Date.parse('2026-12-08T10:04:00Z'),
        lastSync: '2026-12-08T10:00:00Z',
      }),
    ).toBe('recent');
    expect(e.flushed).toBe(0);
  });
  it("sends unsent edits first and won't sync over ones that still failed", async () => {
    const e = edits(['failed']);
    expect(await autoSync(services, e, { lastSync: undefined })).toBe(
      'unsent_edits',
    );
    expect(e.flushed).toBe(1);
  });
  it('carries on past conflicts, which wait for the user', async () => {
    expect(
      await autoSync(services, edits(['conflict']), { lastSync: undefined }),
    ).toBe('nothing_found');
  });
});
