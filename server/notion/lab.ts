import type { NotionClient } from './client';

type Options = { name: string; color?: string }[];
type Props = Record<string, { type: string; select?: { options?: Options }; multi_select?: { options?: Options } }>;

export const LAB_ICONS: Record<string, string> = { Backtest: '🧪', 'Trade recap': '🎓', Challenge: '🎯' };

/** The journal's choices for a column (first name that exists), so a project shares its vocabulary. */
export function optionsFrom(props: Props, names: string[]): Options {
  for (const n of names) {
    const p = props[n];
    const opts = p?.select?.options ?? p?.multi_select?.options;
    if (opts?.length) return opts.slice(0, 100).map(({ name, color }) => ({ name, ...(color ? { color } : {}) }));
  }
  return [];
}

const select = (options: Options) => ({ select: { options } });

/** The core columns every project shares, named so Tradelens maps them without asking. */
export function labColumns(journal: Props) {
  return {
    Name: { title: {} },
    Date: { date: {} },
    Pair: select(optionsFrom(journal, ['Pair', 'Currency Pair', 'Instrument'])),
    Direction: select(optionsFrom(journal, ['Direction']).length ? optionsFrom(journal, ['Direction']) : [{ name: 'Long', color: 'green' }, { name: 'Short', color: 'red' }]),
    Setup: select(optionsFrom(journal, ['Setup', 'Setup Type'])),
    Timeframe: select(optionsFrom(journal, ['Entry Timeframe', 'Timeframe'])),
    Session: select(optionsFrom(journal, ['Session', 'Trading Session'])),
    Location: select([{ name: 'Approaching HVA', color: 'orange' }, { name: 'Responding from HVA', color: 'green' }, { name: 'Mid-range', color: 'gray' }]),
    'Risk %': { number: { format: 'percent' } },
    'R Multiple': { number: { format: 'number' } },
    'Result %': { number: { format: 'percent' } },
    Grade: select(optionsFrom(journal, ['Grade'])),
    Rating: { number: { format: 'number' } },
    Tags: { multi_select: { options: [] } },
    Notes: { rich_text: {} },
    Screenshots: { files: {} },
  };
}

/** Creates a Lab project database on the same page as the trade journal. Returns its data source id. */
export async function createLabDatabase(client: NotionClient, req: { journalDataSourceId: string; name: string; type: string }): Promise<{ dataSourceId: string; url?: string }> {
  const journal = await client.retrieveDataSource(req.journalDataSourceId);
  const db = await client.request<{ parent: { type: string; page_id?: string } }>('GET', `/databases/${journal.parent?.database_id}`);
  if (db.parent.type !== 'page_id' || !db.parent.page_id) throw new Error("Couldn't find the page your trade journal lives on. Create the database in Notion, share it with Tradelens, then choose it under \"Use an existing database\".");
  const created = await client.request<{ url?: string; data_sources: { id: string }[] }>('POST', '/databases', {
    parent: { type: 'page_id', page_id: db.parent.page_id },
    title: [{ type: 'text', text: { content: req.name } }],
    description: [{ type: 'text', text: { content: `Tradelens Lab · ${req.type}` } }],
    icon: { type: 'emoji', emoji: LAB_ICONS[req.type] ?? '🧪' },
    initial_data_source: { properties: labColumns(journal.properties as unknown as Props) },
  });
  return { dataSourceId: created.data_sources[0].id, url: created.url };
}
