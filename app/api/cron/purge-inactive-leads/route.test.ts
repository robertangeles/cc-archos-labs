import { beforeEach, describe, expect, it, vi } from "vitest";

const jobs = vi.hoisted(() => ({ leads: vi.fn(), enquiries: vi.fn() }));
vi.mock("../../../../lib/retention/purge-inactive-leads", () => ({ purgeInactiveLeads: jobs.leads }));
vi.mock("../../../../lib/enquiry", () => ({ purgeOldEnquiries: jobs.enquiries }));

const { POST } = await import("./route");
const SECRET = "s".repeat(32);
const call = (auth = `Bearer ${SECRET}`) =>
  POST(new Request("http://localhost/api/cron/purge-inactive-leads", { method: "POST", headers: { authorization: auth } }) as never);

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  jobs.leads.mockReset().mockResolvedValue({ leadsDeleted: 1, sessionsDeleted: 2, cutoffAt: "x" });
  jobs.enquiries.mockReset().mockResolvedValue(3);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/cron/purge-inactive-leads", () => {
  it("runs both deletions and reports both counts", async () => {
    const body = await (await call()).json();
    expect(body).toMatchObject({ ok: true, leadsDeleted: 1, sessionsDeleted: 2, enquiriesDeleted: 3 });
  });

  it("refuses a wrong secret and deletes nothing", async () => {
    expect((await call("Bearer nope")).status).toBe(401);
    expect(jobs.leads).not.toHaveBeenCalled();
    expect(jobs.enquiries).not.toHaveBeenCalled();
  });

  it.each(["leads", "enquiries"] as const)("still runs the other deletion when %s fails", async (failing) => {
    jobs[failing].mockRejectedValue(new Error("db"));
    expect((await call()).status).toBe(500);
    expect(jobs.leads).toHaveBeenCalledTimes(1);
    expect(jobs.enquiries).toHaveBeenCalledTimes(1);
  });
});
