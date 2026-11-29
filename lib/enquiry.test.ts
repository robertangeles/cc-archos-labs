import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeEnquiryTestDb } from "../tests/helpers/enquiry-test-db";

const state = vi.hoisted(() => ({
  db: null as unknown,
  dbDown: false,
  send: vi.fn(),
}));
vi.mock("./db", () => ({
  getDb: () => {
    if (state.dbDown) throw new Error("database down");
    return state.db;
  },
}));
vi.mock("./resend", () => ({
  getResend: async () => ({ resend: { emails: { send: state.send } }, from: "site@example.com" }),
}));
vi.mock("./integration-config", () => ({
  getIntegrationConfig: async () => ({ contactRecipientEmail: "owner@example.com" }),
}));

const enquiry = await import("./enquiry");

let client: PGlite;

beforeAll(async () => {
  const t = await makeEnquiryTestDb();
  client = t.client;
  state.db = t.db;
});
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("DELETE FROM contact_enquiry");
  state.dbDown = false;
  state.send.mockReset();
  state.send.mockResolvedValue({ data: { id: "m1" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const input = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  organisation: "Analytical Engines",
  message: "We need our data lineage mapped.",
  tags: { source: "linkedin", medium: "post", campaign: "case-1" },
  ip: "10.0.0.1",
};

const rows = async () =>
  (await client.query<Record<string, unknown>>("SELECT * FROM contact_enquiry ORDER BY created_at")).rows;

const insert = (createdAt: Date, over: { sent?: boolean; handled?: boolean } = {}) =>
  client.query(
    `INSERT INTO contact_enquiry (name,email,organisation,message,is_email_sent,handled_at,created_at)
     VALUES ('n','e@x.com','o','a message here',$1,$2,$3)`,
    [over.sent ?? false, over.handled ? new Date().toISOString() : null, createdAt.toISOString()],
  );

const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

describe("submitEnquiry", () => {
  it("saves the enquiry with its source, emails it and marks it sent", async () => {
    expect(await enquiry.submitEnquiry(input)).toBe("sent");
    const [row] = await rows();
    expect(row).toMatchObject({
      email: "ada@example.com",
      is_email_sent: true,
      utm_source: "linkedin",
      utm_medium: "post",
      utm_campaign: "case-1",
    });
    expect(state.send.mock.calls[0][0].text).toContain("Source:       linkedin / post / case-1");
  });

  it("keeps the row unsent when the provider rejects it", async () => {
    state.send.mockResolvedValue({ data: null, error: { name: "validation_error" } });
    expect(await enquiry.submitEnquiry(input)).toBe("send-rejected");
    expect((await rows())[0].is_email_sent).toBe(false);
  });

  it("keeps the row unsent when the send throws", async () => {
    state.send.mockRejectedValue(new Error("network"));
    expect(await enquiry.submitEnquiry(input)).toBe("send-crashed");
    expect((await rows())[0].is_email_sent).toBe(false);
  });

  it("gives up on a send that never answers", async () => {
    state.send.mockReturnValue(new Promise(() => {}));
    expect(await enquiry.submitEnquiry(input, { sendTimeoutMs: 20 })).toBe("send-crashed");
    expect((await rows())[0].is_email_sent).toBe(false);
  });

  it("still sends when the database is down", async () => {
    state.dbDown = true;
    expect(await enquiry.submitEnquiry(input)).toBe("sent");
    expect(state.send).toHaveBeenCalledTimes(1);
  });

  it("reports failure when both the database and the email fail", async () => {
    state.dbDown = true;
    state.send.mockRejectedValue(new Error("network"));
    expect(await enquiry.submitEnquiry(input)).toBe("send-crashed");
  });

  it("never logs the sender's name, address or message", async () => {
    state.send.mockResolvedValue({ data: null, error: { name: "validation_error", message: "ada@example.com bad" } });
    await enquiry.submitEnquiry(input);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toMatch(/Ada|ada@example\.com|lineage/);
  });

  it("accepts the 60th enquiry in an hour and refuses the 61st without sending", async () => {
    for (let i = 0; i < 59; i++) await insert(ago(10 * MIN), { sent: true });
    expect(await enquiry.submitEnquiry(input)).toBe("sent");
    state.send.mockClear();
    expect(await enquiry.submitEnquiry(input)).toBe("over-ceiling");
    expect(state.send).not.toHaveBeenCalled();
    expect(await rows()).toHaveLength(60);
  });

  it("does not count enquiries older than an hour toward the ceiling", async () => {
    for (let i = 0; i < 60; i++) await insert(ago(61 * MIN), { sent: true });
    expect(await enquiry.submitEnquiry(input)).toBe("sent");
  });
});

describe("admin and upkeep", () => {
  it("lists newest first", async () => {
    await insert(ago(60 * MIN));
    await insert(ago(MIN), { sent: true });
    const list = await enquiry.listEnquiries();
    expect(list.map((e) => e.isEmailSent)).toEqual([true, false]);
  });

  it("counts only unsent, unhandled enquiries older than 15 minutes", async () => {
    await insert(ago(16 * MIN)); // counts
    await insert(ago(14 * MIN)); // too new
    await insert(ago(60 * MIN), { sent: true });
    await insert(ago(60 * MIN), { handled: true });
    expect(await enquiry.countStuckEnquiries()).toBe(1);
  });

  it("marks an enquiry handled, and says when it does not exist", async () => {
    await insert(ago(60 * MIN));
    const id = (await rows())[0].id as string;
    expect(await enquiry.markHandled(id)).toBe(true);
    expect(await enquiry.countStuckEnquiries()).toBe(0);
    expect(await enquiry.markHandled("00000000-0000-4000-8000-000000000000")).toBe(false);
  });

  it("purges rows older than 365 days and keeps newer ones", async () => {
    const now = new Date("2027-06-01T00:00:00Z");
    const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
    await insert(days(366));
    await insert(days(364));
    expect(await enquiry.purgeOldEnquiries(now)).toBe(1);
    expect(await enquiry.purgeOldEnquiries(now)).toBe(0);
    expect(await rows()).toHaveLength(1);
  });
});
