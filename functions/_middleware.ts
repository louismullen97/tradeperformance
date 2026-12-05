import { handleEdge, type CloudflareEnv } from '../server/platform/edge';

/** Cloudflare Pages entry point (if deployed as Pages). The Worker entry is worker/index.ts. */
export const onRequest: PagesFunction<CloudflareEnv> = (ctx) => handleEdge(ctx.request, ctx.env, () => ctx.next());
