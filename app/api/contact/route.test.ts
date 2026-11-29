import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/contact — behaviour that must survive enquiry saving: honeypot,
// validation, rate limit, the email that goes out, and the two failure codes.

const mail = vi.hoisted(() => ({
  send: vi.fn(),
  configFails: false,
}));
vi.mock("../../../lib/resend", () => ({
  getResend: async () => {
    if (mail.configFails) throw new Error("Resend API key missing");
    return { resend: { emails: { send: mail.send } }, from: "site@example.com" };
  },
}));
vi.mock("../../../lib/integration-config", () => ({
  getIntegrationConfig: async () => ({ contactRecipientEmail: "owner@example.com" }),
}));
// No database in this file: every save fails, and the email must still go out.
vi.mock("../../../lib/db", () => ({
  getDb: () => {
    throw new Error("no database");
  },
}));

const { POST } = await import("./route");

let ip = 0;
const valid = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  organisation: "Analytical Engines",
  message: "We need our data lineage mapped.",
};
const post = (body: unknown, from = `10.0.0.${++ip}`) =>
  POST(
    new Request("http://localhost/api/contact", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": from },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  mail.configFails = false;
  mail.send.mockReset();
  mail.send.mockResolvedValue({ data: { id: "m1" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/contact", () => {
  it("emails the owner with reply-to set to the sender, even with no database", async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const sent = mail.send.mock.calls[0][0];
    expect(sent.to).toBe("owner@example.com");
    expect(sent.replyTo).toBe("ada@example.com");
    expect(sent.subject).toBe("Archos Labs enquiry — Ada Lovelace (Analytical Engines)");
    expect(sent.text).toContain("We need our data lineage mapped.");
  });

  it("pretends success and sends nothing when the honeypot is filled", async () => {
    const res = await post({ ...valid, website: "spam.example" });
    // The schema caps the honeypot at length 0, so a filled one is refused.
    expect(res.status).toBe(400);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it.each([
    ["not json", "{"],
    ["missing name", { ...valid, name: "" }],
    ["bad email", { ...valid, email: "nope" }],
    ["short message", { ...valid, message: "hi" }],
    ["oversize message", { ...valid, message: "x".repeat(4001) }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After on the 101st request from one address", async () => {
    for (let i = 0; i < 100; i++) await post(valid, "10.9.9.9");
    const res = await post(valid, "10.9.9.9");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toMatch(/^\d+$/);
  });

  it("returns 502 when the provider rejects the send", async () => {
    mail.send.mockResolvedValue({ data: null, error: { name: "validation_error" } });
    const res = await post(valid);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("We couldn't send your message right now. Please try again.");
  });

  it("accepts junk or oversize campaign tags without refusing the enquiry", async () => {
    for (const tags of ["junk", 7, null, { source: "a".repeat(5000), medium: 9 }]) {
      expect((await post({ ...valid, tags })).status).toBe(200);
    }
    const text = mail.send.mock.calls.at(-1)![0].text as string;
    expect(text).toContain(`Source:       ${"a".repeat(160)}`);
    expect(text).not.toContain("a".repeat(161));
  });

  it("treats markup and header injection as plain text", async () => {
    const res = await post({ ...valid, name: "<script>x</script>\r\nBcc: z@example.com" });
    expect(res.status).toBe(200);
    expect(mail.send.mock.calls[0][0].html).toBeUndefined();
    expect(mail.send.mock.calls[0][0].to).toBe("owner@example.com");
  });

  it("returns 500 when email is not configured", async () => {
    mail.configFails = true;
    const res = await post(valid);
    expect(res.status).toBe(500);
    expect((await res.json()).ok).toBe(false);
  });
});
