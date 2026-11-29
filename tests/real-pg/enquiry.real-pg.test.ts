// Real-Postgres proof for lib/enquiry: pglite accepts things the postgres-js
// driver rejects (wiki lesson 2026-10-26), so the save, list, health count and
// purge run once through the real driver. Email is mocked; nothing is sent.
// Skipped unless REAL_PG_URL is set, and refuses any host but this machine.
//
// Run (DEV Postgres only, after migration 0047):
//   ( set -a; . ./.env.local; set +a; REAL_PG_URL="$DATABASE_URL" npx vitest run tests/real-pg/enquiry.real-pg.test.ts )
//
// It works in a throwaway schema, dropped afterwards, so no DEV row is touched.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../lib/db/schema";

const holder = vi.hoisted(() => ({ db: null as unknown, send: vi.fn() }));
vi.mock("../../lib/db", () => ({ getDb: () => holder.db }));
vi.mock("../../lib/resend", () => ({
  getResend: async () => ({ resend: { emails: { send: holder.send } }, from: "site@example.com" }),
}));
vi.mock("../../lib/integration-config", () => ({
  getIntegrationConfig: async () => ({ contactRecipientEmail: "owner@example.com" }),
}));

const enquiry = await import("../../lib/enquiry");
const REAL_PG_URL = process.env.REAL_PG_URL;

describe.skipIf(!REAL_PG_URL)("lib/enquiry on real Postgres", () => {
  const schemaName = `enquiry_proof_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  let admin: postgres.Sql;
  let app: postgres.Sql;

  beforeAll(async () => {
    const host = new URL(REAL_PG_URL!).hostname;
    if (host !== "127.0.0.1" && host !== "localhost") {
      throw new Error(`REAL_PG_URL host must be 127.0.0.1 or localhost, got "${host}". DEV only.`);
    }
    admin = postgres(REAL_PG_URL!, { max: 1, onnotice: () => undefined });
    await admin.unsafe(`CREATE SCHEMA ${schemaName}`);
    app = postgres(REAL_PG_URL!, { max: 1, connection: { search_path: schemaName }, onnotice: () => undefined });
    const statements = readFileSync(join(process.cwd(), "drizzle", "0047_contact_enquiry.sql"), "utf8")
      .split(/-->\s*statement-breakpoint/i)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) await app.unsafe(stmt);
    holder.db = drizzle(app, { schema });
  });

  afterAll(async () => {
    await app?.end();
    await admin?.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
    await admin?.end();
  });

  it("saves, flags, lists, handles and purges through the real driver", async () => {
    holder.send.mockResolvedValueOnce({ data: null, error: { name: "validation_error" } });
    const input = {
      name: "Ada",
      email: "ada@example.com",
      organisation: "Engines",
      message: "A real driver message.",
      tags: { source: "x" },
      ip: "10.0.0.1",
    };
    expect(await enquiry.submitEnquiry(input)).toBe("send-rejected");
    holder.send.mockResolvedValueOnce({ data: { id: "m" }, error: null });
    expect(await enquiry.submitEnquiry(input)).toBe("sent");

    const list = await enquiry.listEnquiries();
    expect(list.map((e) => e.isEmailSent)).toEqual([true, false]);
    expect(list[0].createdAt).toBeInstanceOf(Date);

    const later = new Date(Date.now() + 20 * 60_000);
    expect(await enquiry.countStuckEnquiries(later)).toBe(1);
    expect(await enquiry.markHandled(list[1].id)).toBe(true);
    expect(await enquiry.countStuckEnquiries(later)).toBe(0);

    expect(await enquiry.purgeOldEnquiries(new Date(Date.now() + 366 * 86_400_000))).toBe(2);
  });
});
