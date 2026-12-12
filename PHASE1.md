# Phase 1: Tradelens' own database (foundation)

**Finish line:** the 2027 site reads trades from its own database.
**Status:** built and tested locally. On the 2027 site it waits for the D1 database and R2 bucket (see Setup below). Until they exist, the site behaves exactly as before.

## How it works

- **Notion is still the source of truth.**
  - After every Notion sync, the app copies the trades into the database. It sends only the trades that changed and the ones deleted in Notion.
  - Edits still go to Notion and arrive in the database with the next sync.
- **Settings → Tradelens database (trial):**
  - shows how many trades are in the database;
  - **Notion / Database** switch: where the app reads trades from;
  - **Copy from Notion now**;
  - **Export my data**, a JSON download of everything in the database.
- **Reading from the database:** the app keeps a local copy and asks the server only "what changed since last time". It opens instantly and still works offline.
- **Backups:**
  - D1 Time Travel restores the database to any point in the last 30 days on the paid plan, or 7 days on the free plan.
  - A nightly export goes to R2 at `backups/YYYY-MM-DD.json`. It runs at 03:17 UTC.

## API (`server/db/handler.ts`)

| Route | Does |
| --- | --- |
| `GET /api/db/status` | Is the database there, and how many trades it holds |
| `GET /api/db/changes?since=N` | Every row changed after change number N, deletes included, paged |
| `POST /api/db/save` | Saves one row with its version. Returns 409 with the current row if it changed in the meantime |
| `POST /api/db/import/trades` | Notion trades, matched on id. Unchanged trades are skipped |
| `GET /api/db/export` | Everything, as a JSON download |
| `POST /api/db/images`, `GET /api/db/images/:id` | Images in R2 that never expire |

Migrations live in `server/db/migrations.ts` and run automatically on first use. Locally, the dev server uses a SQLite file at `.cache/tradelens.db` (`TRADELENS_DB=memory` gives a throwaway one) and stores images in `.cache/r2`.

## Tested

- **API tests:** import, skipping unchanged trades, deletes, paging, stale-save rejection, unknown columns ignored, export, and a trade turning back into exactly the same trade.
- **Local test against the test Notion:**
  - The copy ran automatically after the sync: 45 trades.
  - With the switch on "Database", Analyse and the Journal show the same numbers.
  - Every trade matched field for field.
  - No writes to Notion and no errors.

## Setup on the 2027 site (Cloudflare dashboard, about 5 minutes)

1. **Storage & Databases → D1 → Create database**, named `tradelens-staging`. Copy its **Database ID**; it isn't a secret.
2. **R2 → Create bucket**, named `tradelens-staging`. R2 has to be enabled once on the account; the free tier is 10 GB.
   - Optional: add a lifecycle rule that deletes objects under `backups/` after 30 days.
3. Give Claude the Database ID. Claude adds both to `wrangler.jsonc` on dev-2027 and pushes.

The bindings have to be in `wrangler.jsonc`, because bindings added only in the dashboard are replaced on the next deploy.

## Known limits (fixed in later phases)

- Deletes reach the database only from the device that last copied the trades. A brand-new device copies but can't tell what was deleted. Phase 3 fixes this by writing to the database directly.
- Only trades are copied so far. Moments, the playbook, daily logs and plans follow in Phase 2.
- One owner behind the shared password. Real accounts come with tester sign-in.
