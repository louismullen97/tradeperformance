import { blobsFor, handleEdge, sqlFor, type CloudflareEnv } from '../server/platform/edge';
import { exportAll } from '../server/db/handler';

/**
 * Cloudflare Worker entry point. The built app (dist/) is attached as static
 * assets; this Worker runs first on every request to apply the sign-in and
 * serve the API, then hands everything else to the assets.
 */
interface Env extends CloudflareEnv {
  ASSETS: Fetcher;
}

export default {
  fetch(request, env) {
    return handleEdge(request, env, (r = request) => env.ASSETS.fetch(r));
  },
  /** Nightly: a full JSON export of the database into R2 (backups/YYYY-MM-DD.json). */
  async scheduled(_event, env) {
    const sql = sqlFor(env.DB);
    if (!sql || !env.IMAGES) return;
    await env.IMAGES.put(`backups/${new Date().toISOString().slice(0, 10)}.json`, await exportAll(sql), { httpMetadata: { contentType: 'application/json' } });
  },
} satisfies ExportedHandler<Env>;
