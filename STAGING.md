# The Taurus test site

Two copies of Tradelens run side by side:

| | Taurus live site | Taurus test site |
| --- | --- | --- |
| Git branch | `main` | `dev-test` |
| Cloudflare Worker | `tradeperformance` | `tradelens-staging` |
| Notion | Falcon Trading Center (your real journal) | The Tradelens workspace (test copy only) |
| Banner | none | "Taurus test site" on every page |

New features are built on `dev-test` and deploy only to the test Worker. Bug fixes go to
`main` first and are merged into `dev-test` so both stay current. When a feature is ready,
`dev-test` is merged into `main` (with `"name"` in `wrangler.jsonc` set back to
`tradeperformance` and the KV line restored).

## One-time setup in Cloudflare

1. **Workers & Pages → Create → Import a repository** → pick the same GitHub repo.
2. Worker name: **tradelens-staging** (must match `"name"` in `wrangler.jsonc` on `dev-test`).
3. Build command `npm run build`, deploy command `npx wrangler deploy`, build variable
   `NODE_VERSION` = `22`.
4. After it's created: **Settings → Build → Branch control** → production branch **dev-test**.
5. **Settings → Variables and Secrets** (Runtime, type Secret):
   - `NOTION_TOKEN`: a token from a Notion connection made in the **Tradelens** workspace
     (not your personal one), so the test site can never touch the real journal.
   - `APP_PASSWORD`: a password for the test site.
   - `EMBED_TOKEN`: a new random string (`openssl rand -hex 24`).
6. On the **live** Worker (`tradeperformance`): Settings → Build → Branch control → turn off
   builds for non-production branches, so `dev-test` pushes never touch it.
