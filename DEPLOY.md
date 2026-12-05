# Deploying Tradelens to Cloudflare Pages

Tradelens runs on Cloudflare's free tier: the app is served by **Pages**, the small
API (Notion proxy, news, Notion widgets, sign-in) runs as **Pages Functions**
(`functions/_middleware.ts`), and widget data and the news cache live in **Workers KV**.

You only do this once. After that, every push to `main` on GitHub redeploys automatically.

## 1. Create the Pages project

1. Sign in at **dash.cloudflare.com** (create a free account if needed).
2. **Workers & Pages → Create → Pages → Connect to Git.**
3. Authorise GitHub and pick the **tradeperformance** repository.
4. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `dist`
5. Under **Environment variables**, add `NODE_VERSION` = `22`.
6. **Save and Deploy.** The first build takes a couple of minutes. You'll get an address like
   `https://tradeperformance.pages.dev`.

## 2. Create the storage (KV)

1. **Workers & Pages → KV → Create namespace**, name it `tradelens`.
2. Open your Pages project → **Settings → Bindings → Add → KV namespace**.
   - Variable name: `TRADELENS_KV`
   - Namespace: `tradelens`

## 3. Add the secrets

Pages project → **Settings → Variables and Secrets → Add** (choose **Secret** for each):

| Name | Value |
| --- | --- |
| `NOTION_TOKEN` | Your Notion integration token (the same one in `.env.local`). |
| `APP_PASSWORD` | The password you'll use to sign in to Tradelens. Make it long. |
| `EMBED_TOKEN` | A long random string for the Notion widget links. On a Mac run `openssl rand -hex 24` in Terminal and paste the result. |

Then **Deployments → ⋯ on the latest → Retry deployment** so the secrets and the KV
binding take effect.

## 4. First visit

1. Open your `.pages.dev` address and sign in with `APP_PASSWORD`.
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
- **Free-tier limits.** Personal use is far below them (Pages Functions: about 100k
  requests/day; KV: 100k reads and 1k writes/day).
- **Local development is unchanged.** `npm run dev` uses `.env.local`. Leave `APP_PASSWORD`
  unset locally to skip the sign-in. To test the Cloudflare runtime itself:
  `npm run build && npx wrangler pages dev dist --kv TRADELENS_KV --binding APP_PASSWORD=test EMBED_TOKEN=test`.
