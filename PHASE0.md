# Phase 0: trial runs for Tradelens' own database

Phase 0 tests three things before any move away from Notion: the database layout, writing a full page on a phone, and speed at 5,000 trades. Nothing here changes how the app saves data. Notion is still the source of truth on both sites.

## 1. Database layout (draft)

`migrations/0001_init.sql`, for Cloudflare D1 (SQLite). `src/domain/__tests__/schema.test.ts` checks that it applies cleanly.

- **Record types:** six tables with fixed core columns: trades, moments, playbook, daily_log, plans and accounts.
- **Columns every table shares:**
  - `id`: made in the browser, so a trade logged offline already has one.
  - `user_id`.
  - `version`: a save that carries an older version is rejected.
  - `seq`: a running change number, so "what changed since N" is a single query.
  - `deleted_at`: marks deletes, so other devices hear about them through the same sync.
  - `notion_id`: re-running the import matches on this.
  - `props`: custom property values, stored as JSON.
- **property_defs:** every custom property with its type, options (colour, good or bad) and kind (technical, psychology, behaviour, review or context), so Analyse reads the kind instead of guessing from column names.
- **bodies:** one block document per record (BlockNote JSON), plus a plain-text copy for search.
- **images:** an R2 key per image. Page blocks point at the image id, so links never expire.

## 2. Writing a page on a phone (BlockNote 0.57)

Open it on the 2027 site from **Lab → "Try the new page editor (trial)"**, or go to `#/lab/editor`.

- Pick one of your last 30 taken trades. Its notes start the page, and you write the rest: "/" opens headings, lists, checklists and photos.
- The page is saved in this browser only. Nothing goes to Notion. Photos are shrunk to 1,400 px, and "Clear trial pages" removes everything.
- Tested on an emulated iPhone 13:
  - Opens in 0.7 s.
  - The "/" menu works, and a checklist item and a photo were added.
  - Both were still there after a reload.
  - No sideways scrolling and no errors.
- The editor adds about 300 KB (gzipped). It loads only when this page is opened, so the rest of the app is unchanged.
- **Still open:** Louis tries it on his own phone, especially typing, selecting text and adding photos. A headless browser can't show how that feels.

## 3. Speed at 5,000 trades

**Database** (`node scripts/phase0-load.mjs`, SQLite in memory; D1 adds network time per request):

| Task | Time |
| --- | --- |
| Import 5,000 trades with page bodies | 113 ms |
| Read every trade (opening the app) | 23 ms |
| "What changed since?" across all tables | 0.07 ms |
| Save one trade with the version check | 0.02 ms |
| Open one page body | 0.01 ms |
| Search page text | 1 ms |
| Setup and tag summaries in SQL | 1–4 ms |

The database is 7.7 MB. All 5,000 trades come to 3.0 MB of JSON before compression. A stale save was rejected as expected.

**App** (production build, demo mode; time to open each screen, in ms):

| Screen | 2,000 trades | 5,000 trades | 5,000 trades, phone-speed CPU (4× slower) |
| --- | --- | --- | --- |
| Dashboard (first open, includes loading) | 325 | 415 | 923 |
| Journal | 74 | 69 | 301 |
| Analyse | 48 | 71 | 308 |
| Tags | 29 | 46 | 118 |
| Setups | 34 | 32 | 131 |
| Weekly review | 48 | 49 | 151 |
| Psychology | 71 | 101 | 420 |
| Trading plan | 28 | 49 | 162 |

**Result:** passes. At phone speed every page switch is under half a second.

## What this means for Phase 1

- **Layout:** the draft holds up. Final choices for Phase 1:
  - Drizzle or plain SQL;
  - whether tags stay inside `props` JSON (the tag summary took 4 ms, which is fine) or get a table of their own.
- **D1 limits to design for:**
  - The import has to send rows in batches, because D1 caps the values each query can take.
  - Opening the app should load from the local copy, then ask the server only for what changed, rather than downloading 3 MB every time.
- **Editor:** BlockNote stays the choice unless Louis's phone test turns something up.
