/**
 * Turns an error from a Notion call into something a trader can act on.
 * The server already explains token, sharing and write-access problems; this
 * covers what happens before or around it (offline, timeouts, raw HTTP codes).
 */
export function plainError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (!msg) return fallback;
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return "Couldn't reach Tradelens. Check your internet connection and try again.";
  if (/HTTP 401|unauthori[sz]ed/i.test(msg) && !/Notion rejected/i.test(msg)) return 'Your session has ended. Sign in again, then retry.';
  if (/HTTP 5\d\d|timed? ?out|rate limit/i.test(msg)) return "Notion didn't respond in time. Wait a minute and try again.";
  return msg.replace(/^Notion error: /, 'Notion said: ');
}
