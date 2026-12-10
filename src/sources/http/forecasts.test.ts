import { afterEach, describe, expect, it, vi } from 'vitest';
import { localForecasts } from './forecasts';

// A tiny localStorage that throws once it holds more than `limit` characters, like a full browser.
const fakeStorage = (limit: number) => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('quota'); m.set(k, v); } };
};
const shot = { filename: 'c.png', contentType: 'image/png', base64: 'A'.repeat(500), caption: 'CPI spike' };

describe('localForecasts (demo mode)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps charts as pictures with their notes', async () => {
    vi.stubGlobal('localStorage', fakeStorage(1e6));
    const store = localForecasts();
    await store.save('2026-12-10', [{ pair: 'EURJPY', bias: 'Short', setups: [], plan: 'Wait.', images: [shot] }], { notes: 'CPI.', images: [shot] });
    const [f] = await store.list('2026-12-10', '2026-12-10');
    expect(f.day?.images).toEqual([{ url: `data:image/png;base64,${shot.base64}`, name: 'CPI spike' }]);
    expect(f.pairs?.[0]).toMatchObject({ charts: 1, images: [{ name: 'CPI spike' }] });
  });

  it('still saves, with chart counts only, when the browser is full', async () => {
    vi.stubGlobal('localStorage', fakeStorage(400));
    const store = localForecasts();
    await store.save('2026-12-10', [{ pair: 'EURJPY', bias: 'Short', setups: [], plan: 'Wait.', images: [shot] }], { notes: 'CPI.', images: [shot] });
    const [f] = await store.list('2026-12-10', '2026-12-10');
    expect(f.day).toEqual({ notes: 'CPI.', charts: 1 });
    expect(f.pairs?.[0].images).toBeUndefined();
  });
});
