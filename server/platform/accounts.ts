import { json, type AppEnv } from './env';
import { equal, readCookie, sessionCookie, sessionSecret } from './auth';
import { OWNER } from '../db/handler';
import { migrate, type Sql } from '../db/sql';

/**
 * Account sign-in, public routes:
 *   POST /api/auth/email/start   {email}        emails a 6-digit code (local dev: returns it as devCode)
 *   POST /api/auth/email/verify  {email, code}  signs in, creating the account if the email is invited
 *   GET  /api/auth/google                       to Google's consent screen
 *   GET  /api/auth/google/callback              back from Google: signs in and returns to the app
 * New accounts need an invite (INVITE_EMAILS); existing accounts always get in.
 */

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const MAX_CODES_PER_HOUR = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OAUTH_COOKIE = 'tl_oauth';

const err = (status: number, code: string, message: string) => json(status, { error: { code, message } });
const normalise = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isInvited(env: AppEnv, email: string): boolean {
  const list = (env.INVITE_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes('*') || list.includes(email) || (!!env.OWNER_EMAIL && normalise(env.OWNER_EMAIL) === email);
}

/** The account for this email or Google id; created when invited. Null = not invited. */
async function findOrCreate(sql: Sql, env: AppEnv, email: string, google?: { sub: string; name?: string }): Promise<string | null> {
  const ownerEmail = env.OWNER_EMAIL && normalise(env.OWNER_EMAIL) === email;
  const [found] = google
    ? await sql.all<{ id: string }>('SELECT id FROM users WHERE google_sub = ? OR email = ? ORDER BY google_sub IS NULL LIMIT 1', [google.sub, email])
    : await sql.all<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  const id = found?.id ?? (ownerEmail ? OWNER : null);
  if (id) {
    // The owner row may already exist from Phase 1 without an email.
    await sql.run('INSERT OR IGNORE INTO users (id) VALUES (?)', [id]);
    await sql.run('UPDATE users SET email = COALESCE(email, ?), google_sub = COALESCE(google_sub, ?), name = COALESCE(name, ?) WHERE id = ?', [email, google?.sub ?? null, google?.name ?? null, id]);
    return id;
  }
  if (!isInvited(env, email)) return null;
  const created = crypto.randomUUID();
  await sql.run('INSERT INTO users (id, email, google_sub, name) VALUES (?, ?, ?, ?)', [created, email, google?.sub ?? null, google?.name ?? null]);
  return created;
}

async function sendCode(env: AppEnv, email: string, code: string): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [email],
      subject: `${code} is your Tradelens code`,
      text: `Your Tradelens sign-in code is ${code}.\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email.`,
    }),
  });
  return res.ok;
}

export async function handleAuthApi(request: Request, path: string, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  // A JSON body can't be sent by another site's form, so nobody can sign a visitor in to the wrong account.
  if (request.method === 'POST' && !(request.headers.get('Content-Type') ?? '').includes('application/json')) return err(415, 'bad_request', 'Send JSON.');
  const sql = env.db;
  if (!sql) return err(503, 'no_database', 'Accounts need the Tradelens database, which is not set up on this site yet.');
  await migrate(sql);

  if (path === '/email/start' && request.method === 'POST') {
    const email = normalise(((await request.json().catch(() => null)) as { email?: unknown } | null)?.email);
    if (!EMAIL.test(email) || email.length > 200) return err(400, 'bad_email', 'Enter a valid email address.');
    const [known] = await sql.all('SELECT id FROM users WHERE email = ?', [email]);
    if (!known && !isInvited(env, email)) return err(403, 'not_invited', "This email isn't on the tester list yet. Ask for an invite.");
    const now = Date.now();
    const [{ n }] = await sql.all<{ n: number }>('SELECT COUNT(*) AS n FROM login_codes WHERE email = ? AND created_at > ?', [email, now - 3_600_000]);
    if (n >= MAX_CODES_PER_HOUR) return err(429, 'too_many', 'Too many codes asked for. Try again in an hour.');
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    await sql.run('DELETE FROM login_codes WHERE email = ? OR expires_at < ?', [email, now]);
    await sql.run('INSERT INTO login_codes (email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)', [email, await sha256(`${email}:${code}:${sessionSecret(env)}`), now + CODE_MINUTES * 60_000, now]);
    if (await sendCode(env, email, code)) return json(200, { ok: true });
    // Local development has no mail service: show the code instead. A real site never does.
    if (!env.APP_PASSWORD && !env.RESEND_API_KEY) return json(200, { ok: true, devCode: code });
    return err(503, 'no_mail', "Couldn't send the email. Try again, or use another way to sign in.");
  }

  if (path === '/email/verify' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as { email?: unknown; code?: unknown } | null;
    const email = normalise(body?.email);
    const code = typeof body?.code === 'string' ? body.code.replace(/\s/g, '') : '';
    const [row] = await sql.all<{ code_hash: string; attempts: number; expires_at: number }>('SELECT code_hash, attempts, expires_at FROM login_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1', [email]);
    if (!row || row.expires_at < Date.now()) return err(400, 'expired', 'That code has expired. Ask for a new one.');
    if (row.attempts >= MAX_TRIES) return err(429, 'too_many', 'Too many wrong codes. Ask for a new one.');
    if (!equal(row.code_hash, await sha256(`${email}:${code}:${sessionSecret(env)}`))) {
      await sql.run('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?', [email]);
      return err(400, 'wrong_code', "That code isn't right.");
    }
    await sql.run('DELETE FROM login_codes WHERE email = ?', [email]);
    const id = await findOrCreate(sql, env, email);
    if (!id) return err(403, 'not_invited', "This email isn't on the tester list yet. Ask for an invite.");
    return json(200, { ok: true }, { 'Set-Cookie': await sessionCookie(request, env, id) });
  }

  if (path === '/google' && request.method === 'GET') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return err(404, 'not_set_up', 'Google sign-in is not set up on this site.');
    const state = crypto.randomUUID();
    const to = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    to.search = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${url.origin}/api/auth/google/callback`, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }).toString();
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return new Response(null, { status: 302, headers: { Location: to.toString(), 'Set-Cookie': `${OAUTH_COOKIE}=${state}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure}` } });
  }

  if (path === '/google/callback' && request.method === 'GET') {
    const back = (problem?: string, cookie?: string) => {
      const headers = new Headers({ Location: problem ? `/login?error=${problem}` : '/' });
      headers.append('Set-Cookie', `${OAUTH_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0`);
      if (cookie) headers.append('Set-Cookie', cookie);
      return new Response(null, { status: 302, headers });
    };
    const state = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !code || !state || state !== readCookie(request, OAUTH_COOKIE)) return back('google');
    const token = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: `${url.origin}/api/auth/google/callback`, grant_type: 'authorization_code' }),
    }).then((r) => (r.ok ? (r.json() as Promise<{ access_token?: string }>) : null));
    if (!token?.access_token) return back('google');
    const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } }).then((r) =>
      r.ok ? (r.json() as Promise<{ sub?: string; email?: string; email_verified?: boolean; name?: string }>) : null,
    );
    const email = normalise(info?.email);
    if (!info?.sub || !email || info.email_verified !== true) return back('google');
    const id = await findOrCreate(sql, env, email, { sub: info.sub, name: info.name });
    if (!id) return back('not_invited');
    return back(undefined, await sessionCookie(request, env, id));
  }

  return err(404, 'not_found', `No route /api/auth${path}`);
}
