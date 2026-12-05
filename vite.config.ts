import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Connect, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { handleApi } from './server/app';
import type { AppEnv } from './server/platform/env';
import { FileStore } from './server/platform/fileStore';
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
