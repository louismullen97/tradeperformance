import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { KeyValueStore } from './env';

/** Local stand-in for Cloudflare KV: one JSON file per key under a folder. Node only. */
export class FileStore implements KeyValueStore {
  constructor(private readonly dir: string) {}
  private path(key: string) {
    return join(this.dir, `${key.replace(/[^a-zA-Z0-9_.-]/g, '_')}.json`);
  }
  async get(key: string) {
    try {
      return await readFile(this.path(key), 'utf8');
    } catch {
      return null;
    }
  }
  async put(key: string, value: string) {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(key), value);
  }
}
