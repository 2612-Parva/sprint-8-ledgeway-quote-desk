# Ledgeway Quote Desk

Shared quote tracking for Ledgeway Electric (Sprint 8). Wes, Tom, customers, and Joanne use one free hosted link. Changes save to a Supabase database and appear on other devices in realtime. No localStorage source of truth. No card. Simulated records only.

## Stack (same as Sprint 7)

- Plain HTML / CSS / JS
- Supabase Postgres + realtime
- GitHub Pages

## Setup

1. Create a **new free** Supabase project.
2. Open **SQL Editor**, paste and run `supabase-setup.sql`.
3. Open **Project Settings → API**. Copy **Project URL** and **anon public** key into `config.js`.
4. Enable realtime for table `quotes` if the SQL publication line failed (Database → Replication).
5. In the SQL editor, replace `REPLACE_WITH_RANDOM_PRIVATE_TOKEN` with a long random token before running the script.
6. Open the site with `?access=YOUR_PRIVATE_TOKEN` and click **Load Wes sheet seed**.

Private Friday link example:

`https://2612-parva.github.io/sprint-8-ledgeway-quote-desk/?access=YOUR_PRIVATE_TOKEN`

Do not post the access link publicly. Public Pages URL without `access` stays read-only.

## Local run

```powershell
python -m http.server 4173
```

Open `http://127.0.0.1:4173/?access=YOUR_PRIVATE_TOKEN`

## Friday tasks

See `friday-tasks.md` (6 silent tasks: Wes, Tom×2, Customer×2, Joanne).
See `one-page-impact-note.md` for ownership, cost, approvals, and limits.

## Limits

- Does not send real email/SMS.
- Does not connect to live Ledgeway accounts until Joanne approves.
- Cannot give Tom more weeknight hours or stop spring volume.
