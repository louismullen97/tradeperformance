# Backlog: on hold, to come back to

Saved 13 Dec 2026. Nothing here is being worked on until Louis picks it up.

1. **Screenshots inside Notion toggles and columns.** Only top-level images on a Notion page come
   through (`server/notion/images.ts` reads the first 100 top-level blocks). Small, contained fix.
2. **Customisable dashboard.** Preview canvas: https://claude.ai/artifact/8KgpEJPA9utqc8woiKEA3K.
   Held until Tradelens is released.
3. **Selling Tradelens.** Notion sign-in (OAuth) for other people, Stripe monthly subscriptions,
   landing / about / sign-up pages. Held until release.
4. **Email sign-in codes (Resend).** Only needed once other people use it.
5. **Storage for the test site.** Held.

## Ideas asked about (13 Dec 2026), not started

6. **Red news at the top of the daily forecast.** The Overview calendar already reads the
   ForexFactory feed (`/api/news`); show that day's red events in the forecast window. The free feed
   only covers the current week, so days further ahead show only the projected NFP.
7. **Publish a forecast as a public page.** A "Publish" button that gives a long, unguessable link
   showing just that forecast, read-only, with no sign-in. Can follow the embed widgets' pattern
   (`server/embed/`, secret token in the address). Needs: stored snapshot or live read, images served
   publicly for that page only, an Unpublish button, and care that nothing else leaks.

## Next: test journals (agreed 14 Dec 2026)

1. **v1** — Lab → Testing: "New test journal" asks only for a name and creates a Notion database with the main journal's columns. Log trade gets a clear "Log to: Live / <test journal>" choice (remembered for the session only). Each test journal is its own source in Analyse and in the gap analysis. Retire the old Tests form.
2. **v2** — Tags per test journal, with "promote to main journal".
3. **v3** — Tags per setup, ticked on each setup page in the Trading plan (one tag list, filtered by setup).
4. **With sign-up** — Strategy starter lists (5 good / 5 bad tags per strategy), built from what v1–v3 show.
