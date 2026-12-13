# Tester accounts (2027 test site)

Testers sign in with **Google** or an **emailed 6-digit code**. Each account has its own trades in Tradelens'
database; nobody can see anyone else's. Testers have no access to the site's Notion: they bring their journal
in as a CSV file (Settings → Import a database → Upload CSV).

You keep signing in with the site password as before. That is the **owner** account: your Notion, your data.

## What a tester can do today

- Sign in (Google or email code), on any device. Their trades follow them.
- Upload a CSV journal, match its columns, check it, import it. Re-importing the same file updates trades.
- Use Analyse, Journal, Dashboard and Review on those trades.
- Settings → Your account: download all their data, sign out, delete the account (and everything in it).

Not yet: logging new trades inside Tradelens, and per-person Notion. Moments, reviews and lessons a tester writes
stay in their browser for now (only trades are in their account).

## Switching it on (Cloudflare → Workers & Pages → tradelens-staging)

1. **Database first.** Follow PHASE1.md to create the D1 database and the R2 bucket, and send Claude the D1
   Database ID. Accounts need the database; without it the sign-in page only offers the password.
2. **Settings → Variables and Secrets**, add as *secrets*:

   | Name | Value |
   | --- | --- |
   | `SESSION_SECRET` | A long random string (40+ characters). Signs sign-in cookies. |
   | `INVITE_EMAILS` | Testers' emails, comma-separated. Only these can create an account. `*` lets anyone in. |
   | `OWNER_EMAIL` | Optional: your email. Signing in with it (Google or code) opens your owner account. |

3. **Google sign-in** (works without your own domain):
   1. console.cloud.google.com → create a project → APIs & Services → OAuth consent screen: External, app name
      Tradelens, add your email. While it's in "Testing", add each tester as a test user (up to 100).
   2. Credentials → Create credentials → OAuth client ID → Web application.
      Authorised redirect URI: `https://tradelens-staging.louismullen97.workers.dev/api/auth/google/callback`
   3. Add the two values as secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

4. **Email codes** (needs a domain you own, e.g. tradelens.app):
   1. Sign up at resend.com (free: 3,000 emails a month, 100 a day), add and verify your domain.
   2. Create an API key. Add secrets `RESEND_API_KEY` and `MAIL_FROM` (e.g. `Tradelens <login@yourdomain>`).

   Without a verified domain Resend only delivers to your own address, so until then testers use Google.

## Trying it locally

`npm run dev`, then open `/login`. With no mail service the code is shown on the page; with no `INVITE_EMAILS`
in `.env.local` anyone can sign up locally. Open `/` without signing in and you're the owner, as before.
