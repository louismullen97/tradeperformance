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
import { loginPage } from './server/platform/auth';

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
    configureServer: (server) => {
      server.middlewares.use('/api', middleware);
      // The sign-in page, to try account sign-in locally (with no APP_PASSWORD you're the owner until you sign in).
      server.middlewares.use('/login', (_req, res) => void sendResponse(res, loginPage(env)));
    },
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
        INVITE_EMAILS: env.INVITE_EMAILS || '*',
        OWNER_EMAIL: env.OWNER_EMAIL || undefined,
        GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || undefined,
        GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || undefined,
        RESEND_API_KEY: env.RESEND_API_KEY || undefined,
        MAIL_FROM: env.MAIL_FROM || undefined,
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
