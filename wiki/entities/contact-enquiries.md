---
title: Contact enquiries — saved, traceable, alerted
category: entity
created: 2026-11-29
updated: 2026-11-30
related: [[deployment-architecture]], [[2026-10-26-pglite-accepts-what-postgres-js-rejects]]
---

Every contact form message is saved before it is emailed, so a failed send loses nothing.

**Status: live on PROD since 2026-11-30 (PR #275, release steps 1 to 4). Open: step 5, adding the health address to the uptime monitor.**

## Pieces
- `contact_enquiry` table: `drizzle/0047_contact_enquiry.sql`. `lib/enquiry.ts` is its only reader and writer.
- `POST /api/contact`: save (5 s limit), send (10 s limit), mark sent. A failed send shows the visitor a mail link carrying what they typed. A database failure does not stop the email.
- Limits: 100 requests per address per hour, and 60 saved enquiries per hour across all senders (429 with the mail link).
- Campaign tags: `lib/campaign-tags.ts` keeps `utm_*` for the browser session from any landing page and sends them with a contact or booking. Nothing is stored or sent after "Reject" on the cookie banner. A bad tag is cut or dropped, never rejected.
- Admin: `/admin/enquiries`, newest 200, with "Mark handled" for unsent ones.
- Public address on the failure message: Admin → SEO & Brand → Public contact email.
- Health: `GET /api/health/enquiry` answers 503 while an enquiry is unsent, unhandled and older than 15 minutes.
- Retention: 365 days, deleted by the daily `purge-inactive-leads` cron. The period is stated on `/privacy`; change both together.

## Release steps (PROD)
1. `pg_dump` backup, check `__drizzle_applied`, then `DATABASE_URL="<PROD>" node scripts/db-apply.mjs`. Before merging: merging deploys the code.
2. Update `/privacy`: saved contact details, 365 days, campaign tags and the cookie choice.
3. Merge. Then set the public contact email in the admin.
4. Send one real message. Check the email arrives, the row shows "Emailed", and the health address answers 200.
5. Add the health address to the uptime monitor.

Rollback: revert the merge. The table can stay; older code ignores it.

## When the monitor alerts
Open `/admin/enquiries`, answer the "Not emailed" message by hand, press "Mark handled", then check the email integration settings.

## Tests
`lib/enquiry.test.ts`, `app/api/contact/route.test.ts`, `app/api/admin/enquiries/[id]/route.test.ts`, `tests/e2e/enquiry.spec.ts` (never sends email). Real Postgres: see the header of `tests/real-pg/enquiry.real-pg.test.ts`.
