import { json, type AppEnv } from './env';
import { OWNER } from '../db/handler';
import { migrate } from '../db/sql';

/**
 * Who is signed in. A signed, expiring cookie proves it; nothing secret is stored in the browser.
 *   "u.<user id>.<expiry>.<sig>"  an account (email code or Google, see accounts.ts)
 *   "<expiry>.<sig>"              the owner, signed in with APP_PASSWORD
 * Uses Web Crypto, which Node 18+ and Cloudflare both provide.
 */

const COOKIE = 'tl_session';
const DAYS = 30;
const enc = new TextEncoder();

export async function sign(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`tradelens:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
  return btoa(String.fromCharCode(...sig)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

export function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie') ?? '';
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export interface Viewer {
  id: string;
  /** The owner's account reads the site's Notion; nobody else's does. */
  owner: boolean;
}

export const sessionSecret = (env: AppEnv) => env.SESSION_SECRET || env.APP_PASSWORD || 'local-dev-only';
const secureFlag = (request: Request) => (new URL(request.url).protocol === 'https:' ? '; Secure' : '');

/** The signed-in account, or null. With no APP_PASSWORD (local development) the owner is signed in by default. */
export async function viewerOf(request: Request, env: AppEnv): Promise<Viewer | null> {
  const cookie = readCookie(request, COOKIE);
  if (cookie?.startsWith('u.')) {
    const [, id, expiry, sig] = cookie.split('.');
    const valid = !!id && !!expiry && !!sig && Number(expiry) > Date.now() && equal(sig, await sign(`u.${id}.${expiry}`, sessionSecret(env)));
    // A deleted account's cookie stops working at once.
    if (valid && env.db) {
      await migrate(env.db);
      const [user] = await env.db.all('SELECT id FROM users WHERE id = ?', [id]);
      if (user) return { id, owner: id === OWNER };
    }
  }
  if (!env.APP_PASSWORD) return { id: OWNER, owner: true };
  if (!cookie) return null;
  const [expiry, sig] = cookie.split('.');
  if (!expiry || !sig || Number(expiry) < Date.now()) return null;
  return equal(sig, await sign(expiry, env.APP_PASSWORD)) ? { id: OWNER, owner: true } : null;
}

export async function isAuthenticated(request: Request, env: AppEnv): Promise<boolean> {
  return !!(await viewerOf(request, env));
}

/** Set-Cookie value that signs `userId` in for 30 days. */
export async function sessionCookie(request: Request, env: AppEnv, userId: string): Promise<string> {
  const expiry = String(Date.now() + DAYS * 86_400_000);
  const value = `u.${userId}.${expiry}.${await sign(`u.${userId}.${expiry}`, sessionSecret(env))}`;
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secureFlag(request)}`;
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
  return json(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secureFlag(request)}` });
}

export function logout(): Response {
  return json(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
}

/** Paths anyone can load: the login itself, the embed widgets and static assets. */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname === '/api/login' ||
    pathname.startsWith('/api/auth/') ||
    pathname === '/embed' ||
    pathname === '/embed.html' ||
    pathname.startsWith('/api/embed/') ||
    pathname.startsWith('/api/shared/') ||
    pathname.startsWith('/f/') ||
    pathname.startsWith('/d/') ||
    pathname.startsWith('/p/') ||
    pathname.startsWith('/assets/') ||
    /^\/(favicon|apple-touch-icon|icon-\d+\.png|manifest\.webmanifest)/.test(pathname)
  );
}

export function loginPage(env: AppEnv): Response {
  const accounts = !!env.db;
  const google = accounts && !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET;
  const password = !!env.APP_PASSWORD;
  // Email codes only where they can arrive: Resend set up, or local dev (no password, code shown on screen).
  const email = accounts && ((!!env.RESEND_API_KEY && !!env.MAIL_FROM) || !password);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Taurus · Sign in</title>
<style>
:root{color-scheme:light dark;--bg:#f6f6f4;--card:#fff;--text:#18181b;--muted:#5c5c62;--line:rgba(128,128,128,.35);--accent:#5b5bd6;--loss:#b8343d}
@media (prefers-color-scheme:dark){:root{--bg:#111113;--card:#1b1b1f;--text:#ededf0;--muted:#9a9aa3}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
main{width:min(380px,100%);background:var(--card);border-radius:12px;padding:28px;box-shadow:0 0 0 1px rgba(0,0,0,.06),0 12px 32px -8px rgba(0,0,0,.18);display:grid;gap:14px}
form{display:grid;gap:12px}h1{margin:0;font-size:22px}p{margin:0;color:var(--muted);font-size:14px}
input{height:44px;border-radius:8px;border:1px solid var(--line);padding:0 12px;font:inherit;font-size:16px;background:transparent;color:inherit}
button,.google{height:44px;border:0;border-radius:8px;background:var(--accent);color:#fff;font:inherit;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;text-decoration:none}
.google{background:transparent;color:inherit;border:1px solid var(--line)}
.link{background:none;color:var(--muted);height:auto;font-weight:400;text-decoration:underline;justify-content:flex-start;padding:0}
.or{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.or:before,.or:after{content:"";flex:1;border-top:1px solid var(--line)}
.err{color:var(--loss);min-height:1.2em;font-size:13px}[hidden]{display:none!important}
.steps{display:grid;gap:6px;font-size:13px;color:var(--muted)}.bar{height:6px;border-radius:99px;background:var(--line);overflow:hidden}.bar i{display:block;height:100%;width:0;background:var(--accent);transition:width .3s}
button[aria-busy=true]{opacity:.75;cursor:progress}@media (prefers-reduced-motion:reduce){.bar i{transition:none}}
</style></head><body><main>
<div><h1>Taurus</h1><p>${email || google ? 'Sign in or create your account.' : 'Enter your password to continue.'}</p></div>
${email ? '<div class="steps" id="st"><div class="bar" role="progressbar" aria-label="Sign-in steps" aria-valuemin="0" aria-valuemax="3" aria-valuenow="0"><i id="sb"></i></div><span id="sl">Step 1 of 3: your email</span></div>' : ''}
${google ? `<a class="google" href="/api/auth/google"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.8 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>Continue with Google</a><div class="or">or</div>` : ''}
${email ? `<form id="ef"><input id="em" type="email" autocomplete="email" placeholder="you@example.com" required aria-label="Email"><button type="submit">Email me a code</button></form>
<form id="cf" hidden><p id="sent"></p><input id="co" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" placeholder="6-digit code" required aria-label="Code"><button type="submit">Sign in</button><button type="button" class="link" id="again">Use a different email</button></form>` : ''}
${password ? `${email ? '<button type="button" class="link" id="pw">Site owner? Sign in with the password</button>' : ''}<form id="pf"${email ? ' hidden' : ''}><input id="p" type="password" autocomplete="current-password" placeholder="Password" required aria-label="Password"><button type="submit">Sign in</button></form>` : ''}
<div class="err" id="e" role="alert"></div></main>
<script>
const $=(id)=>document.getElementById(id),e=$('e');
const problems={not_invited:"That Google account isn't on the tester list yet. Ask for an invite.",google:"Google sign-in didn't finish. Try again."};
const q=new URLSearchParams(location.search).get('error');if(q)e.textContent=problems[q]||'Sign in failed.';
const done=()=>location.pathname==='/login'?location.replace('/'):location.reload();
const step=(n,t)=>{const b=$('sb');if(!b)return;b.style.width=(n/3*100)+'%';b.parentNode.setAttribute('aria-valuenow',n);$('sl').textContent=t};
async function post(url,body,btn,label){e.textContent='';const was=btn&&btn.textContent;if(btn){btn.disabled=true;btn.setAttribute('aria-busy','true');btn.textContent=label}try{return await send(url,body)}finally{if(btn){btn.disabled=false;btn.removeAttribute('aria-busy');btn.textContent=was}}}
async function send(url,body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>null);if(!r.ok)e.textContent=(j&&j.error&&j.error.message)||'Sign in failed.';return r.ok?(j||{}):null}
$('ef')&&$('ef').addEventListener('submit',async(ev)=>{ev.preventDefault();step(0.5,'Step 1 of 3: sending your code…');const j=await post('/api/auth/email/start',{email:$('em').value},ev.submitter,'Sending…');if(!j)return step(0,'Step 1 of 3: your email');step(1,'Step 2 of 3: the code we sent');
$('ef').hidden=true;$('cf').hidden=false;$('sent').textContent=j.devCode?'Local test: your code is '+j.devCode:'We emailed a code to '+$('em').value+'. It works for 10 minutes.';if(j.devCode)$('co').value=j.devCode;$('co').focus()});
$('cf')&&$('cf').addEventListener('submit',async(ev)=>{ev.preventDefault();step(1.5,'Step 2 of 3: checking the code…');if(await post('/api/auth/email/verify',{email:$('em').value,code:$('co').value},ev.submitter,'Checking…')){step(3,'Step 3 of 3: opening Taurus…');done()}else step(1,'Step 2 of 3: the code we sent')});
$('again')&&$('again').addEventListener('click',()=>{$('cf').hidden=true;$('ef').hidden=false;e.textContent='';step(0,'Step 1 of 3: your email')});
$('pw')&&$('pw').addEventListener('click',()=>{$('pf').hidden=false;$('pw').hidden=true;$('st')&&($('st').hidden=true);$('p').focus()});
$('pf')&&$('pf').addEventListener('submit',async(ev)=>{ev.preventDefault();if(await post('/api/login',{password:$('p').value},ev.submitter,'Signing in…'))done()});
</script></body></html>`;
  return new Response(html, { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
