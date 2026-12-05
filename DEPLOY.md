# Deploying Tradelens to Cloudflare Pages

Tradelens runs on Cloudflare's free tier as a **Worker** (`worker/index.ts`) with the built
app attached as static files. The Worker applies the sign-in and serves the small API
(Notion proxy, news, Notion widgets). Widget settings and the news cache live in **Workers KV**.
(A Pages setup also works — `functions/_middleware.ts` — if your account still offers Pages.)

You only do this once. After that, every push to `main` on GitHub redeploys automatically.

## 1. Create the Worker from GitHub

1. Sign in at **dash.cloudflare.com** (free account).
2. **Workers & Pages → Create application → Import a repository** → connect GitHub and
   pick **tradeperformance**.
3. Settings:
   - Project / Worker name: **tradeperformance** (must match `"name"` in `wrangler.jsonc`)
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy` (the default)
   - Build variable: `NODE_VERSION` = `22`
4. **Deploy.** You'll get an address like `https://tradeperformance.<your-subdomain>.workers.dev`.

## 2. Create the storage (KV)

1. **Storage & Databases → KV → Create** a namespace called `tradelens`.
2. Copy its **ID** and add it to `wrangler.jsonc` (or send it to Claude to add):
   ```jsonc
   "kv_namespaces": [{ "binding": "TRADELENS_KV", "id": "<namespace id>" }]
   ```
   Push the change; Cloudflare redeploys with the storage attached. (The ID isn't secret.)

## 3. Add the secrets

Worker → **Settings → Variables and Secrets → Add** (type **Secret** for each):

| Name | Value |
| --- | --- |
| `NOTION_TOKEN` | Your Notion integration token (the same one in `.env.local`). |
| `APP_PASSWORD` | The password you'll use to sign in to Tradelens. Make it long. |
| `EMBED_TOKEN` | A long random string for the Notion widget links. On a Mac run `openssl rand -hex 24` in Terminal and paste the result. |

Secrets apply straight away and are kept across deploys.

## 4. First visit

1. Open your `.workers.dev` address and sign in with `APP_PASSWORD`.
2. Go to **Imports → Find my databases → Sync**. This is a new browser, so it starts
   empty, the same as any new device.
3. Scroll to **Notion widgets** and copy the three links into your Trading Centre with
   `/embed`:
   - **This month** → Home, in the "This month" box above the calendar
   - **Equity curve** → Performance, under "Equity curve"
   - **Missed-trade patterns** → Missed Trades, in "Patterns this quarter"

   Add `&theme=dark` to a link if you use Notion in dark mode. The equity link also takes
   `&metric=pct` (P/L % instead of R) and `&range=all|ytd|90d`.

## Good to know

- **Security.** Everything except the sign-in page and the widgets needs your password.
  Widgets need the secret `EMBED_TOKEN` in their link and only ever show summary numbers.
  Your Notion token never leaves Cloudflare. To revoke the widget links, change
  `EMBED_TOKEN` and redeploy.
- **What syncs between devices.** Your Notion data does, because every device reads it from
  Notion. Data kept only in Tradelens (Daily ASRs saved without Notion, goals, focus-area
  history) still lives in each browser until Tradelens gets its own database.
- **Free-tier limits.** Personal use is far below them (Workers: about 100k
  requests/day; KV: 100k reads and 1k writes/day).
- **Local development is unchanged.** `npm run dev` uses `.env.local`. Leave `APP_PASSWORD`
  unset locally to skip the sign-in. To test the Cloudflare runtime itself:
  `npm run build && npx wrangler pages dev dist --kv TRADELENS_KV --binding APP_PASSWORD=test EMBED_TOKEN=test`.
