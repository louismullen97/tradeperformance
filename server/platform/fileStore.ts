import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { KeyValueStore } from './env';
import type { BlobStore } from '../db/handler';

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

/** Local stand-in for R2: one file per image under a folder, with its type beside it. Node only. */
export class FileBlobStore implements BlobStore {
  constructor(private readonly dir: string) {}
  private path(key: string) {
    return join(this.dir, key.replace(/[^a-zA-Z0-9_.-]/g, '_'));
  }
  async put(key: string, data: ArrayBuffer, contentType: string) {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(key), Buffer.from(data));
    await writeFile(`${this.path(key)}.type`, contentType);
  }
  async get(key: string, range?: { offset: number; length: number }) {
    try {
      const buf = await readFile(this.path(key));
      const from = buf.byteOffset + (range?.offset ?? 0);
      return { body: buf.buffer.slice(from, range ? from + range.length : buf.byteOffset + buf.byteLength) as ArrayBuffer, contentType: await readFile(`${this.path(key)}.type`, 'utf8') };
    } catch {
      return null;
    }
  }
}
