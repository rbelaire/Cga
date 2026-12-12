# Carencro Golf Association site

Live site: https://rbelaire.github.io/Cga/

React + Firebase site for the public schedule and for board members running an event.

- Public pages: schedule, pairings, standings, members, rules, sponsors.
- Admin: a step-by-step event flow (field including flights, pairings, scores, publish) plus roster, accounts, downloads, and history.
- Firestore documents stay compatible with the current live data. No migration.
- GitHub Pages serves the production build from `/Cga/`. Routes use `HashRouter`.

## Commands

```bash
npm install
npm run dev          # live Firestore, http://localhost:5173/#/
npm run dev:seed     # practice admin, no live writes, http://localhost:5174/#/admin
npm test
npm run lint
npm run build        # output in out/
```

CI runs lint, tests, and the production build on pull requests to `main`.

## Environment

Copy `.env.example` to `.env.local` and set the `VITE_FIREBASE_*` client keys. Practice mode is `npm run dev:seed` (`VITE_DATA_BACKEND=seed`). Do not set that flag for a production build.

Sign-in is email/password or Google. Admin access is the owner account, an admin row in `cga/users`, or `users/{uid}.roles` containing `admin`. An empty user list does not make every signed-in person an admin.

## Data

Public reads: `cga/members`, `cga/standings`, `cga/poy`, `cga/ptm`, `cga/beginningOfYearPtm`, `cga/tournamentStatus`, `cgaResults`, `cgaPairings`, `cgaLifecycle`.

Admin writes those plus `cgaScores`, `cgaPayments`, `cgaPaymentMeta`, `cga/credits`, `cga/users`, `cga/pairingRules`, and snapshots. New log entries go to `cgaChangelog` and `cgaCreditTx` when the rules allow it, and otherwise append to the existing `cga/changelog` and `cga/creditTransactions` arrays (kept to the latest 200). Publishing and undo use a Firestore transaction. A revision in tournament status ties each publication to its snapshot. Restore reverses one publication at a time.

The first publish records opening balances for participating players. New results carry a linked flag. Later publishes replay the linked score history by event date, keeping the original tournament targets. The handicap table combines legacy flight rows by player name. The public PTM list and points record are projections for existing clients. Save all existing data before migrating names, which still identify players.

`firestore.rules` in this repo matches that split. It is not deployed by CI. Deploy it separately when the board is ready. Until then, the app still works with the rules that are already live.

See `CLAUDE.md` for the engineering map.

## Integration checks

- Run `npx vite --mode seed --port 5191 --strictPort` and then `python tests/practice.py` from the project root. The script needs Python Playwright, Chromium, openpyxl and pdftotext. It saves browser traces and download samples to `../work/practice`. The large fixture only runs in practice mode.
- With a disposable Firestore emulator on 127.0.0.1 port 8811 for project `demo-cga`, run `node tests/firestore.mjs`. This checks the Firestore adapter, transaction conflicts and rollback. Run it separately from Vite development sessions.
