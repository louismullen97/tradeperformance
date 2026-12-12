# Trading-style simulations

Six simulated journals, each written the way a different kind of trader keeps one: their own column names, their own quirks, and patterns planted on purpose. Each journal runs through Tradelens' real column matching, checks and import, and then through the same analysis the Analyse, Setups and Tags pages use. The question is whether Tradelens finds what we know is there.

Run it with `npx vite-node scripts/simulate.ts`. `src/domain/__tests__/strategies.test.ts` keeps every style passing.

## Result: 52 of 52 checks pass (after the fixes below)

| Style | What's special | Rows → imported | Found |
| --- | --- | --- | --- |
| London scalper | 1,212 trades in a year, 3–7 a day, a "Mistakes" column, sessions | 1,212 → 1,212 | 12/12: best and worst setup, Asian session loses, "Overtrading" hurts, "A+ setup" helps |
| Swing trader | 220 trades over 3 years, 3R targets, "Confluences" and "Emotions" columns | 220 → 220 | 9/9: "Weekly level" helps, "FOMO" hurts |
| Backtester | 500 backtests, 80 live and 25 missed trades of one setup | 605 → 605 | 7/7: its "P/L" column read as percentages; "Retest confirmed" wins on backtests but is rare on live trades; "Early entry" hurts |
| ICT / SMC | "Model", "Killzone", "RR" and "Confluence" columns; NAS100 and XAUUSD | 400 → 400 | 9/9: "PnL" read as percentages; Silver Bullet best, NY PM killzone loses, "SMT divergence" helps |
| Messy beginner | text columns, "EUR/USD" and "eurusd", setup typos, no R column, some risk missing | 150 → 126 | 6/6: "3 Touch", "3-touch" and "three touch" counted as one setup |
| Indices & gold | NAS100, US30, XAUUSD, GER40; Behaviour and Technical columns | 300 → 300 | 9/9: "Followed plan" helps, "Revenge trading" hurts |

The beginner's 24 rows left out are the ones with no risk and no R, where the result really can't be worked out. They show in the import wizard with the reason.

## What the simulations caught, now fixed (on 2027)

1. **Journals with only R, or only P/L %, imported nothing.** Tradelens needed both columns, so the backtester, the ICT trader and the beginner each imported 0 trades. Now, when the risk is known, the missing one is worked out: P/L % = R × risk, or R = P/L % ÷ risk. The wizard notes this on the column.
2. **Look-alike trades were silently dropped, including on every Notion sync.** Two trades with the same date, pair, setup, risk and result counted as duplicates. The scalper lost 59 real trades, mostly identical −1R losses, which **overstated his results by about 57R** (+219.5R shown against a true +162.8R). A look-alike Notion page is now kept. It's still flagged in the import wizard so it can be unticked. Pasted rows (CSV) still leave out duplicates by default.
3. **Mistakes showed as "Where your edge is"** when they happened to pay: "Moved stop" for the scalper, "Impatient" for the swing trader. Mistakes are now never listed as edge, the same rule the A+ trade profile already used.
4. **"Impatient", "Nervous", "Stressed", "Bored", "Tired", "Angry" and "Panicked"** now count as negative feelings.
5. **"Three touch" and "3 Touch"** are now the same setup. Number words one to ten count as digits.
6. **A "P/L" or "PnL" column holding percentages was read as money.** When P/L % has no column of its own and the values match R × risk on at least 80% of rows, the column is read as P/L %, and the import wizard says so. A column holding real money amounts stays money.

Two early misses came from the test data, not Tradelens: the planted effect was weaker than the random noise. The figures Tradelens showed matched the raw journal exactly. The test data was made clearer.

## Not simulated yet

- **Falcon:** needs a short description of how it's traded (setups, timeframes, trades a week, what gets tagged).
- Daily reviews, Moments and Flow logs: only trade journals are simulated so far.
- The pages themselves, on screen: the checks run the same analysis functions the pages call, not the screens.
