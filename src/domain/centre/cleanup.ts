/**
 * Keep only data from the Notion databases Tradelens is actually connected to.
 *
 * Demo mode imports sample journals into the same browser storage, and a
 * database can be switched off in the Trading Centre. When the live workspace
 * loads, anything from a Notion database that isn't in it (or is switched off)
 * is removed, so real results are never mixed with sample or old data.
 */
interface Sourced {
  source?: { kind: string; datasetId: string };
}

/** Notion dataset ids present in stored data that should no longer be there. */
export function foreignDatasets(items: Sourced[], liveIds: Iterable<string>, excluded: Iterable<string> = []): string[] {
  const live = new Set(liveIds);
  for (const id of excluded) live.delete(id);
  const out = new Set<string>();
  for (const i of items) {
    if (i.source?.kind === 'notion' && !live.has(i.source.datasetId)) out.add(i.source.datasetId);
  }
  return [...out];
}

export interface CleanupStores {
  trades: { list(): Promise<Sourced[]>; removeDataset(id: string): Promise<number> };
  flow: { list(): Promise<Sourced[]>; removeDataset(id: string): Promise<number> };
  daily: { list(): Promise<Sourced[]>; removeDataset(id: string): Promise<number> };
  playbook: { list(): Promise<Sourced[]>; replaceDataset(id: string, entries: never[]): Promise<void> };
  accounts?: { list(): Promise<Sourced[]>; replaceDataset(id: string, entries: never[]): Promise<void> };
  moments?: { list(): Promise<Sourced[]>; replaceDataset(id: string, entries: never[]): Promise<void> };
  lessons?: { list(): Promise<Sourced[]>; replaceDataset(id: string, entries: never[]): Promise<void> };
  tests?: { list(): Promise<Sourced[]>; replaceDataset(id: string, entries: never[]): Promise<void> };
}

/** Returns how many trades were removed. */
export async function removeForeignData(stores: CleanupStores, liveIds: string[], excluded: string[]): Promise<number> {
  let removedTrades = 0;
  for (const id of foreignDatasets(await stores.trades.list(), liveIds, excluded)) removedTrades += await stores.trades.removeDataset(id);
  for (const id of foreignDatasets(await stores.flow.list(), liveIds, excluded)) await stores.flow.removeDataset(id);
  for (const id of foreignDatasets(await stores.daily.list(), liveIds, excluded)) await stores.daily.removeDataset(id);
  for (const id of foreignDatasets(await stores.playbook.list(), liveIds, excluded)) await stores.playbook.replaceDataset(id, []);
  if (stores.moments) for (const id of foreignDatasets(await stores.moments.list(), liveIds, excluded)) await stores.moments.replaceDataset(id, []);
  if (stores.lessons) for (const id of foreignDatasets(await stores.lessons.list(), liveIds, excluded)) await stores.lessons.replaceDataset(id, []);
  if (stores.tests) for (const id of foreignDatasets(await stores.tests.list(), liveIds, excluded)) await stores.tests.replaceDataset(id, []);
  if (stores.accounts) for (const id of foreignDatasets(await stores.accounts.list(), liveIds, excluded)) await stores.accounts.replaceDataset(id, []);
  return removedTrades;
}
