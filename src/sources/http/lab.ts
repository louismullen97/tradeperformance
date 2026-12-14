import type { LabType } from '../../domain/lab/projects';

/** Make a project's Notion database next to the journal, with the journal's options. */
export async function createLabDatabase(baseUrl: string, body: { journalDataSourceId: string; name: string; type: LabType }): Promise<{ dataSourceId: string; url?: string }> {
  const res = await fetch(`${baseUrl}/lab-project`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.dataSourceId) throw new Error(json?.error?.message ?? `Couldn't create the project (HTTP ${res.status}).`);
  return json;
}
