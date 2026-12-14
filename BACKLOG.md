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

## Next: Lab testing + setup validation (agreed 14 Dec 2026)

Decisions from Louis:
- **One Notion database per Lab project**, grouped under a "Lab" page Tradelens creates. Core columns locked (pair, direction, setup, timeframe, session, location, result, grade, rating); one free tag column per project, new tags addable while logging; "Promote to my plan" later.
- **Project types:** Backtest, Trade recap (mentor; "+ Lesson" one tap, links to Knowledge), Challenge (own database: a Falcon-specific choice, so it stays a project type, not a switch on live trades).
- **Feel:** Lab → Testing shows recent projects first, "New project" asks only name + type. No extra steps, no new concepts on other pages until used.
- **HQ = rating ≥ 3.5 and Grade not Invalid** ("enough confluence to make sense and be repeatable", not perfection).
- **Setup:** one single-select "Setup" column (2 Touch, 3 Touch, Insurance Entry, V-Shape). Done in the 2026 journal on 14 Dec: duplicate multi-select dropped, "Setup Type" renamed "Setup".

Build order:
1. Lab projects v1 (create by name + type, list recent, log into a project, each project a source in Analyse). Retire the old Tests form.
2. Location field + HQ switch in Analyse.
3. Setups → Validation: recipe per setup, invalidators, Live / Backtest / Mentor side by side, faded below n=10; Candidate setups → "Add to plan".
4. Project tags v2 ("promote to plan"); tags per setup v3.
5. With sign-up: strategy starter lists.
