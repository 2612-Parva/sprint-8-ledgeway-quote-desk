# Sprint 8 — Ledgeway Quote Desk

Ledgeway Quote Desk is a shared prototype for tracking electrical quote requests from first contact to quote sent. It gives Wes, Tom, Joanne, and customers a clear view of the same simulated information without relying on one person's spreadsheet or browser.

## Live prototype

[Open the public read-only prototype](https://2612-parva.github.io/sprint-8-ledgeway-quote-desk/)

The private team URL is distributed separately. Anyone with that URL can change the shared demo records, so it should only be posted in the restricted project portal.

## What the prototype demonstrates

- **Wes:** answer customer chases using Tom's planned date and update quote outcomes.
- **Tom:** see the active quote pile, draft prices, mark quotes sent, and record requests received by text.
- **Customer:** submit a simulated request and look up quote timing or amount.
- **Joanne:** see waiting, overdue, chasing, and unplanned requests in one view.
- **Shared updates:** changes appear across devices using the same database.

## Sprint 8 question

Can one shared quote desk reduce missed requests and help Ledgeway answer customers before the spring heat-pump rush?

This prototype tests whether clearer ownership, quote timing, and a visible backlog are useful before investing in a production system.

## Demo data and access

- All customer and quote records are simulated.
- The public link is read-only.
- The private team link allows changes to the shared demo database.
- Browser storage is not used as the source of truth.
- Direct public database writes are blocked.

## Run locally

1. Copy the project files.
2. Add the Supabase project URL and publishable key to `config.js`.
3. Run `supabase-setup.sql` in a new Supabase project if a separate demo database is needed.
4. Start a local server:

```powershell
python -m http.server 4173
```

Open `http://127.0.0.1:4173/` for the read-only view. Add the separately configured access token only when testing team editing.

## Important limits

- The prototype does not send real email or SMS messages.
- It is not connected to Ledgeway's live customer systems.
- Suggested prices and automated customer messages require Joanne's approval.
- It supports quote coordination but cannot create more estimating time for Tom.
