import { loadCentre } from '../../domain/centre/settings';
import type { MappingConfigRepository } from '../../domain/mapping/repository';

/**
 * Tells the server which trade journal(s) the Notion embed widgets should read,
 * and how their columns map. Sent on start-up and whenever a trade mapping is
 * saved; the server then reads the journal from Notion itself.
 */
export async function pushEmbedConfig(mappings: MappingConfigRepository): Promise<void> {
  const { roles, excluded = [] } = loadCentre();
  const centreTrades = roles.trades;
  const ids = (await mappings.listDatasetIds('notion')).filter((id) => !excluded.includes(id) && (!centreTrades?.length || centreTrades.includes(id)));
  const sources = [];
  for (const id of ids) {
    const config = await mappings.find('notion', id);
    if (config) sources.push({ dataset: { id, kind: 'notion' as const, name: config.source.datasetName }, config });
  }
  if (!sources.length) return;
  await fetch('/api/embed-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sources }) }).catch(() => undefined);
}

/** Wrap a mapping repository so saving a trade mapping refreshes the embed config. */
export function withEmbedSync(repo: MappingConfigRepository): MappingConfigRepository {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void pushEmbedConfig(repo), 1500);
  };
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (prop === 'save')
        return async (config: Parameters<MappingConfigRepository['save']>[0]) => {
          await target.save(config);
          if (!config.source.target || config.source.target === 'trades') schedule();
        };
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

export interface EmbedInfo {
  enabled: boolean;
  token: string | null;
}

export async function fetchEmbedInfo(): Promise<EmbedInfo | null> {
  const res = await fetch('/api/embed-info').catch(() => null);
  return res?.ok ? ((await res.json()) as EmbedInfo) : null;
}
