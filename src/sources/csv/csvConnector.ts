import { schemaFingerprint, type DataSourceConnector, type SourceDataset, type SourceProperty, type SourceRecord, type SourceSchema, type SourceValue } from '../../domain/source/types';

/** Reads RFC 4180 CSV: quoted fields, "" for a quote, commas and line breaks inside quotes. Also takes ; or tab separators. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell), rows.push(row), (row = []), (cell = '');
    } else cell += c;
  }
  if (cell !== '' || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

interface CsvFile {
  id: string;
  name: string;
  addedAt: string;
  header: string[];
  rows: string[][];
}

const KEY = 'tradelens.csv.v1';
const NUMBER = /^[-+]?\d+(\.\d+)?$/;

/**
 * Journals uploaded as CSV files (exports from a spreadsheet, MT4/MT5 or another journal app). Each file is a
 * dataset; the import wizard maps and checks it exactly like a Notion database. Files are kept in this browser
 * so a re-import or a mapping change can read them again.
 */
export class CsvConnector implements DataSourceConnector {
  readonly kind = 'csv' as const;
  readonly label = 'CSV';

  constructor(private readonly storage: Storage | undefined = globalThis.localStorage) {}

  private files(): CsvFile[] {
    try {
      return JSON.parse(this.storage?.getItem(KEY) ?? '[]') as CsvFile[];
    } catch {
      return [];
    }
  }

  /** Adds a file and returns its dataset id. Throws with a plain message when it isn't a usable CSV. */
  addFile(name: string, text: string): string {
    const [header, ...rows] = parseCsv(text);
    if (!header || header.length < 2 || !rows.length) throw new Error("That file doesn't look like a CSV with a header row and trades under it.");
    // A random id, so two people's "journal.csv" never share trade ids in the database.
    const file: CsvFile = { id: `csv-${crypto.randomUUID().slice(0, 8)}`, name: name.replace(/\.csv$/i, ''), addedAt: new Date().toISOString(), header: header.map((h, i) => h.trim() || `Column ${i + 1}`), rows };
    this.storage?.setItem(KEY, JSON.stringify([...this.files(), file]));
    return file.id;
  }

  private find(id: string): CsvFile {
    const f = this.files().find((x) => x.id === id);
    if (!f) throw new Error('That CSV file is no longer in this browser. Upload it again.');
    return f;
  }

  async listDatasets(): Promise<SourceDataset[]> {
    return this.files().map((f) => ({ id: f.id, kind: 'csv', name: f.name, icon: '📄', recordCount: f.rows.length, lastEditedTime: f.addedAt, workspace: 'Uploaded file' }));
  }

  async getSchema(datasetId: string): Promise<SourceSchema> {
    const f = this.find(datasetId);
    const properties: SourceProperty[] = f.header.map((name, i) => {
      const filled = f.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
      const numeric = filled.length > 0 && filled.every((v) => NUMBER.test(v));
      return { id: `c${i}`, name, type: numeric ? 'number' : 'text', nativeType: 'csv' };
    });
    return { datasetId, properties, fingerprint: schemaFingerprint(properties) };
  }

  async fetchRecords(datasetId: string): Promise<SourceRecord[]> {
    const f = this.find(datasetId);
    const { properties } = await this.getSchema(datasetId);
    return f.rows.map((r, n) => {
      const values: Record<string, SourceValue> = {};
      properties.forEach((p, i) => {
        const v = (r[i] ?? '').trim();
        values[p.id] = !v ? { kind: 'empty' } : p.type === 'number' ? { kind: 'number', number: Number(v) } : { kind: 'text', text: v };
      });
      return { id: `r${n + 1}`, values };
    });
  }
}
