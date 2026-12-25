# Working on Tradelens

## Which version to change (standing rule from Louis)

There are two versions of Taurus (formerly Tradelens), called the **live site** and the **test site**.
The branch is still named `dev-2027` (renaming it would break the test Worker's build settings); it means the test site, not the year.

| | Taurus live site | Taurus test site |
| --- | --- | --- |
| Branch | `main` | `dev-2027` |
| Cloudflare Worker | `tradeperformance` | `tradelens-staging` |
| Address | tradeperformance.louismullen97.workers.dev | tradelens-staging.louismullen97.workers.dev |
| Notion | Personal workspace (real journal; carries on through 2027) | Tradelens workspace (test template) |

**Test Notion = the "Louis Mullen's Space" workspace** (integration "Tradelens Test"). Change it
through the Notion API token saved on the cloud environment (api.notion.com), not the Notion
connector: that connector reaches the personal workspace, whose "Tradelens Trading Centre" copy
is not what the test site reads.

**By default, make every change on `dev-2027` only.** Do not commit or push to `main`
unless Louis explicitly says the change is for the live site. If a request is
ambiguous, assume the test site. When a fix does go to `main`, also merge `main` into `dev-2027`.

When merging `dev-2027` into `main`: keep `"name": "tradeperformance"` and the live
`kv_namespaces` entry in `wrangler.jsonc` (the `dev-2027` copy points at the test Worker).
See STAGING.md.

## Checks before pushing

`npx tsc -b --noEmit`, `npx vitest run`, `npm run build`, `npx wrangler deploy --dry-run`.

## Coding style: Ponytail

Use the `ponytail` skill (in `.claude/skills/`, full level) for every coding task: the smallest
complete change, reuse what exists, a small test for risky logic, and end with one line on what
was skipped. Also available: `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt`.
Copied from github.com/DietrichGebert/ponytail (ebd8654, MIT, see PONYTAIL-LICENSE); skills only,
without its hooks.
