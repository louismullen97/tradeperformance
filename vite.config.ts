import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Connect, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { handleApi } from './server/app';
import type { AppEnv } from './server/platform/env';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { FileBlobStore, FileStore } from './server/platform/fileStore';
import { syncSql, type Sql } from './server/db/sql';
import { sendResponse, toRequest } from './server/platform/node';

/**
 * Runs the same /api router as Cloudflare Pages Functions inside the dev and
 * preview servers. Secrets come from .env.local (no VITE_ prefix), so they are
 * never bundled into the browser code; storage is a folder under .cache.
 */
function api(env: AppEnv): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res) => {
    void toRequest(req).then((request) => handleApi(request, env)).then((response) => sendResponse(res, response));
  };
  return {
    name: 'tradelens-api',
    configureServer: (server) => void server.middlewares.use('/api', middleware),
    configurePreviewServer: (server) => void server.middlewares.use('/api', middleware),
  };
}

/** Local stand-in for D1: a SQLite file under .cache (TRADELENS_DB=memory for a throwaway one). */
function localDb(): Sql {
  let db: Sql | undefined;
  const open = () => {
    if (db) return db;
    if (process.env.TRADELENS_DB === 'memory') return (db = syncSql(new DatabaseSync(':memory:')));
    mkdirSync('.cache', { recursive: true });
    return (db = syncSql(new DatabaseSync('.cache/tradelens.db')));
  };
  // Opened on first use, so builds and tests don't create the file.
  return { all: (s, p) => open().all(s, p), run: (s, p) => open().run(s, p), batch: (l) => open().batch(l) };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      api({
        NOTION_TOKEN: env.NOTION_TOKEN || undefined,
        APP_PASSWORD: env.APP_PASSWORD || undefined,
        EMBED_TOKEN: env.EMBED_TOKEN || 'local-dev-embed',
        store: new FileStore('.cache/kv'),
        db: localDb(),
        blobs: new FileBlobStore('.cache/r2'),
      }),
    ],
    build: {
      rollupOptions: { input: { main: resolve(__dirname, 'index.html'), embed: resolve(__dirname, 'embed.html') } },
    },
    test: {
      include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    },
  } as UserConfig;
});
