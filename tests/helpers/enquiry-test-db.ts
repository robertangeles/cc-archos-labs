import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../../lib/db/schema";
import type { DB } from "../../lib/db";

// Ephemeral Postgres (pglite) for contact enquiries. Replays the real migration,
// so tests exercise the table and indexes production gets. contact_enquiry has no
// foreign keys, so nothing else needs to exist.

export async function makeEnquiryTestDb(): Promise<{ db: DB; client: PGlite }> {
  const client = new PGlite();
  const statements = readFileSync(join(process.cwd(), "drizzle", "0047_contact_enquiry.sql"), "utf8")
    .split(/-->\s*statement-breakpoint/i)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const stmt of statements) await client.exec(stmt);
  return { db: drizzle(client, { schema }) as unknown as DB, client };
}
