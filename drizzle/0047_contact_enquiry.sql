-- Migration 0047: saved contact enquiries — one new table
--
-- Hand-written, matching the convention since 0031 (never `pnpm db:generate`:
-- the drizzle snapshot stops at 0030). Applied via scripts/db-apply.mjs. Purely
-- additive: one CREATE TABLE and its indexes. No change to any existing table.
-- Idempotent.
--
-- Every contact form submission is saved before it is emailed, so a failed send
-- loses nothing. lib/enquiry.ts is the only reader and writer. Rows older than
-- 365 days are deleted by the daily purge-inactive-leads job (see /privacy).
--
-- ROLLBACK: nothing references this table. Older code ignores it.

CREATE TABLE IF NOT EXISTS "contact_enquiry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"organisation" text NOT NULL,
	"message" text NOT NULL,
	"is_email_sent" boolean DEFAULT false NOT NULL,
	"handled_at" timestamp with time zone,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Serves the admin list (newest first), the hourly ceiling count and the purge.
CREATE INDEX IF NOT EXISTS "contact_enquiry_created_at_idx" ON "contact_enquiry" USING btree ("created_at");
--> statement-breakpoint
-- Serves the health check: "unsent, unhandled enquiries older than 15 minutes".
CREATE INDEX IF NOT EXISTS "contact_enquiry_unsent_idx" ON "contact_enquiry" USING btree ("created_at") WHERE "is_email_sent" = false AND "handled_at" IS NULL;
