import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeEnquiryTestDb } from "../../../../../tests/helpers/enquiry-test-db";

// Mark-handled (admin) and the health check it silences, against the real table.

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../../../../../lib/db", () => ({ getDb: () => holder.db }));

const { PATCH } = await import("./route");
const { GET: health } = await import("../../../health/enquiry/route");

let client: PGlite;
let origin: string;

beforeAll(async () => {
  const t = await makeEnquiryTestDb();
  client = t.client;
  holder.db = t.db;
  const { getSiteUrl } = await import("../../../../../lib/site-config");
  origin = new URL(getSiteUrl()).origin;
});
afterAll(() => client.close());
beforeEach(() => client.exec("DELETE FROM contact_enquiry"));

const stuck = async () =>
  (
    await client.query<{ id: string }>(
      `INSERT INTO contact_enquiry (name,email,organisation,message,created_at)
       VALUES ('n','e@x.com','o','a message here', now() - interval '1 hour') RETURNING id`,
    )
  ).rows[0].id;

const patch = (id: string, headers: Record<string, string> = { origin }) =>
  PATCH(new Request(`${origin}/api/admin/enquiries/${id}`, { method: "PATCH", headers }), {
    params: Promise.resolve({ id }),
  });

describe("enquiry health and mark handled", () => {
  it("alerts on a stuck enquiry until it is marked handled", async () => {
    expect((await health()).status).toBe(200);
    const id = await stuck();
    const red = await health();
    expect(red.status).toBe(503);
    expect(await red.json()).toEqual({ ok: true, stuck: 1 });
    expect((await patch(id)).status).toBe(200);
    expect((await health()).status).toBe(200);
  });

  it.each([
    ["no origin", {}],
    ["another site", { origin: "https://evil.example" }],
  ])("refuses a request with %s and changes nothing", async (_label, headers) => {
    const id = await stuck();
    expect((await patch(id, headers as Record<string, string>)).status).toBe(403);
    expect((await health()).status).toBe(503);
  });

  it("rejects a malformed id and reports an unknown one", async () => {
    expect((await patch("1 OR 1=1")).status).toBe(400);
    expect((await patch("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});
