import type { IncomingMessage, ServerResponse } from 'node:http';

/** Node http ⇄ web Request/Response, so the dev server can run the shared router. */
export async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const body = chunks.length && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
  return new Request(`http://${req.headers.host ?? 'localhost'}${req.originalUrl ?? req.url}`, { method: req.method, headers, body });
}

export async function sendResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await response.arrayBuffer()));
}

declare module 'node:http' {
  interface IncomingMessage {
    /** Set by Connect when the request was routed through a mount path. */
    originalUrl?: string;
  }
}
