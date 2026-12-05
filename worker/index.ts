import { handleEdge, type CloudflareEnv } from '../server/platform/edge';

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
    return handleEdge(request, env, () => env.ASSETS.fetch(request));
  },
} satisfies ExportedHandler<Env>;
