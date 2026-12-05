import { json, type AppEnv } from './env';

/**
 * Single-user password login. A signed, expiring cookie proves the password
 * was entered; nothing secret is stored in the browser. Uses Web Crypto, which
 * Node 18+ and Cloudflare both provide.
 */

const COOKIE = 'tl_session';
const DAYS = 30;
const enc = new TextEncoder();

async function sign(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`tradelens:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
  return btoa(String.fromCharCode(...sig)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie') ?? '';
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

/** True when no password is configured (local dev) or the session cookie is valid. */
export async function isAuthenticated(request: Request, env: AppEnv): Promise<boolean> {
  if (!env.APP_PASSWORD) return true;
  const cookie = readCookie(request, COOKIE);
  if (!cookie) return false;
  const [expiry, sig] = cookie.split('.');
  if (!expiry || !sig || Number(expiry) < Date.now()) return false;
  return equal(sig, await sign(expiry, env.APP_PASSWORD));
}

export async function login(request: Request, env: AppEnv): Promise<Response> {
  if (!env.APP_PASSWORD) return json(200, { ok: true });
  const body = (await request.json().catch(() => null)) as { password?: string } | null;
  const ok = typeof body?.password === 'string' && equal(body.password, env.APP_PASSWORD);
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return json(401, { error: { code: 'wrong_password', message: 'That password is not right.' } });
  }
  const expiry = String(Date.now() + DAYS * 86_400_000);
  const value = `${expiry}.${await sign(expiry, env.APP_PASSWORD)}`;
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return json(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure}` });
}

export function logout(): Response {
  return json(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
}

/** Paths anyone can load: the login itself, the embed widgets and static assets. */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname === '/api/login' ||
    pathname === '/embed' ||
    pathname === '/embed.html' ||
    pathname.startsWith('/api/embed/') ||
    pathname.startsWith('/assets/') ||
    /^\/favicon/.test(pathname)
  );
}

export function loginPage(): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tradelens · Sign in</title>
<style>
:root{color-scheme:light dark;--bg:#f6f6f4;--card:#fff;--text:#18181b;--muted:#5c5c62;--accent:#5b5bd6;--loss:#b8343d}
@media (prefers-color-scheme:dark){:root{--bg:#111113;--card:#1b1b1f;--text:#ededf0;--muted:#9a9aa3}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
form{width:min(360px,100%);background:var(--card);border-radius:12px;padding:28px;box-shadow:0 0 0 1px rgba(0,0,0,.06),0 12px 32px -8px rgba(0,0,0,.18);display:grid;gap:14px}
h1{margin:0;font-size:20px}p{margin:0;color:var(--muted);font-size:14px}
input{height:40px;border-radius:8px;border:1px solid rgba(128,128,128,.35);padding:0 12px;font:inherit;background:transparent;color:inherit}
button{height:40px;border:0;border-radius:8px;background:var(--accent);color:#fff;font:inherit;font-weight:600;cursor:pointer}
.err{color:var(--loss);min-height:1.2em;font-size:13px}
</style></head><body>
<form id="f"><h1>Tradelens</h1><p>Enter your password to continue.</p>
<input id="p" type="password" autocomplete="current-password" placeholder="Password" required autofocus>
<button type="submit">Sign in</button><div class="err" id="e" role="alert"></div></form>
<script>
document.getElementById('f').addEventListener('submit',async(ev)=>{ev.preventDefault();const e=document.getElementById('e');e.textContent='';
const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('p').value})});
if(r.ok){location.replace(location.pathname==='/login'?'/':location.href)}else{const j=await r.json().catch(()=>null);e.textContent=(j&&j.error&&j.error.message)||'Sign in failed.'}});
</script></body></html>`;
  return new Response(html, { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
