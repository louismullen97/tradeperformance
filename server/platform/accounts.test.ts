import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../app';
import { MemoryStore, type AppEnv } from './env';
import { syncSql } from '../db/sql';
import { loginPage } from './auth';

const env = (extra: Partial<AppEnv> = {}): AppEnv => ({
  APP_PASSWORD: 'correct horse',
  SESSION_SECRET: 'test-secret',
  INVITE_EMAILS: 'ann@example.com, bob@example.com',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'Tradelens <login@example.com>',
  store: new MemoryStore(),
  db: syncSql(new DatabaseSync(':memory:')),
  ...extra,
});
const call = (e: AppEnv, path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  handleApi(
    new Request(`https://tradelens.example${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      headers: { 'Content-Type': 'application/json', ...(init.cookie ? { Cookie: init.cookie } : {}) },
    }),
    e,
  );

/** Captures the emailed code instead of sending it. */
function mailbox() {
  const sent: { to: string; code: string }[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { to: string[]; subject: string };
    sent.push({ to: body.to[0], code: body.subject.slice(0, 6) });
    return new Response('{}', { status: 200 });
  });
  return sent;
}

async function signIn(e: AppEnv, email: string): Promise<string> {
  const sent = mailbox();
  expect((await call(e, '/api/auth/email/start', { body: { email } })).status).toBe(200);
  const res = await call(e, '/api/auth/email/verify', { body: { email, code: sent.at(-1)!.code } });
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0];
}

afterEach(() => vi.unstubAllGlobals());

describe('accounts', () => {
  it('signs in with an emailed code, only for invited emails', async () => {
    const e = env();
    mailbox();
    expect((await call(e, '/api/auth/email/start', { body: { email: 'eve@example.com' } })).status).toBe(403);
    const cookie = await signIn(e, ' Ann@Example.com ');
    const me = await (await call(e, '/api/me', { cookie })).json();
    expect(me).toMatchObject({ owner: false, email: 'ann@example.com' });
    // The same email signs in to the same account next time.
    expect(await (await call(e, '/api/me', { cookie: await signIn(e, 'ann@example.com') })).json()).toMatchObject({ id: me.id });
  });

  it('refuses wrong codes, and locks the code after 5 tries', async () => {
    const e = env();
    const sent = mailbox();
    await call(e, '/api/auth/email/start', { body: { email: 'bob@example.com' } });
    const wrong = sent[0].code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call(e, '/api/auth/email/verify', { body: { email: 'bob@example.com', code: wrong } })).status).toBe(400);
    expect((await call(e, '/api/auth/email/verify', { body: { email: 'bob@example.com', code: sent[0].code } })).status).toBe(429);
  });

  it("keeps each account's data apart, and keeps members out of the site's Notion", async () => {
    const e = env();
    const ann = await signIn(e, 'ann@example.com');
    const bob = await signIn(e, 'bob@example.com');
    const row = { id: 'm1', logged_at: '2026-12-01T10:00', type: 'Skip', title: "Ann's" };
    expect((await call(e, '/api/db/save', { body: { table: 'moments', row, version: null }, cookie: ann })).status).toBe(200);

    const bobsView = await (await call(e, '/api/db/changes?since=0', { cookie: bob })).json();
    expect(bobsView.changes.moments).toEqual([]);
    // Bob can't overwrite Ann's row by reusing its id.
    const clash = await call(e, '/api/db/save', { body: { table: 'moments', row: { ...row, title: "Bob's" }, version: 1 }, cookie: bob });
    expect(clash.status).toBe(409);
    expect((await clash.json()).current).toBeNull();
    const annsView = await (await call(e, '/api/db/changes?since=0', { cookie: ann })).json();
    expect(annsView.changes.moments.map((m: { title: string }) => m.title)).toEqual(["Ann's"]);

    expect((await call(e, '/api/notion/status', { cookie: bob })).status).toBe(403);
    expect((await call(e, '/api/embed-info', { cookie: bob })).status).toBe(403);
  });

  it('lets the owner in with the password, and OWNER_EMAIL opens the same account', async () => {
    const e = env({ OWNER_EMAIL: 'louis@example.com' });
    const pw = await call(e, '/api/login', { body: { password: 'correct horse' } });
    const owner = pw.headers.get('Set-Cookie')!.split(';')[0];
    expect(await (await call(e, '/api/me', { cookie: owner })).json()).toMatchObject({ id: 'owner', owner: true });
    await call(e, '/api/db/save', { body: { table: 'moments', row: { id: 'o1', logged_at: '2026-12-01T10:00', type: 'Skip' }, version: null }, cookie: owner });

    const byEmail = await signIn(e, 'louis@example.com');
    expect(await (await call(e, '/api/me', { cookie: byEmail })).json()).toMatchObject({ id: 'owner', owner: true });
    expect((await (await call(e, '/api/db/changes?since=0', { cookie: byEmail })).json()).changes.moments).toHaveLength(1);
    expect((await call(e, '/api/me/delete', { method: 'POST', cookie: byEmail })).status).toBe(403);
  });

  it('deletes an account with its data, and its cookie stops working', async () => {
    const e = env();
    const ann = await signIn(e, 'ann@example.com');
    await call(e, '/api/db/save', { body: { table: 'moments', row: { id: 'a1', logged_at: '2026-12-01T10:00', type: 'Skip' }, version: null }, cookie: ann });
    expect((await call(e, '/api/me/delete', { method: 'POST', cookie: ann })).status).toBe(200);
    expect((await call(e, '/api/me', { cookie: ann })).status).toBe(401);
    expect(await e.db!.all('SELECT * FROM moments')).toEqual([]);
  });

  it('only takes sign-in requests sent as JSON', async () => {
    const res = await handleApi(new Request('https://tradelens.example/api/auth/email/verify', { method: 'POST', body: '{"email":"ann@example.com","code":"123456"}', headers: { 'Content-Type': 'text/plain' } }), env());
    expect(res.status).toBe(415);
  });

  it('shows the code on screen only on a local site with no mail service', async () => {
    const local = env({ APP_PASSWORD: undefined, RESEND_API_KEY: undefined, INVITE_EMAILS: '*' });
    expect((await (await call(local, '/api/auth/email/start', { body: { email: 'new@example.com' } })).json()).devCode).toMatch(/^\d{6}$/);
    const live = env({ RESEND_API_KEY: undefined });
    const res = await call(live, '/api/auth/email/start', { body: { email: 'ann@example.com' } });
    expect(res.status).toBe(503);
    expect(await res.json()).not.toHaveProperty('devCode');
  });
});

describe('sign-in page', () => {
  it('offers email codes only once they can be sent; the owner password stays', async () => {
    const withMail = await loginPage(env()).text();
    expect(withMail).toContain('id="ef"');
    expect(withMail).toContain('Site owner? Sign in with the password');
    const noMail = await loginPage(env({ RESEND_API_KEY: undefined, MAIL_FROM: undefined })).text();
    expect(noMail).not.toContain('id="ef"');
    expect(noMail).toContain('<form id="pf">');
    expect(noMail).toContain('Enter your password to continue.');
  });
});
