import { test, expect, type Page } from "@playwright/test";
import { SignJWT } from "jose";
import postgres from "postgres";

// Saved enquiries in a real browser. /api/contact is intercepted in every form
// test, so nothing is ever emailed. The admin test seeds one row in the DEV
// database (refused for any other host), then removes it.

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3007";

async function fill(page: Page, message = "We need our data lineage mapped.") {
  await page.getByLabel("Name", { exact: true }).fill("E2E Visitor");
  await page.getByLabel("Work email").fill("e2e@example.com");
  await page.getByLabel("Organisation").fill("E2E Org");
  await page.getByLabel("What’s on your mind?").fill(message);
}

async function intercept(page: Page, status: number) {
  const sent: Array<{ tags?: Record<string, string> }> = [];
  await page.route("**/api/contact", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      status,
      json: status === 200 ? { ok: true } : { ok: false, error: "We couldn't send your message right now. Please try again." },
    });
  });
  return sent;
}

const failureLink = (page: Page) => page.getByRole("alert").getByRole("link");

test.describe("contact form", () => {
  test("sends the tags from the landing page after the visitor moves to contact", async ({ page }) => {
    const sent = await intercept(page, 200);
    await page.goto("/about?utm_source=linkedin&utm_medium=post&utm_campaign=e2e", { waitUntil: "networkidle" });
    await page.goto("/contact", { waitUntil: "networkidle" });
    await fill(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Message sent")).toBeVisible();
    expect(sent[0].tags).toEqual({ source: "linkedin", medium: "post", campaign: "e2e" });
  });

  test("sends no tags after cookies were rejected", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("archos_consent", "denied"));
    const sent = await intercept(page, 200);
    await page.goto("/contact?utm_source=linkedin", { waitUntil: "networkidle" });
    await fill(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Message sent")).toBeVisible();
    expect(sent[0].tags).toEqual({});
  });

  for (const status of [500, 502, 429]) {
    test(`offers an email link carrying the message on ${status}, keeping the form`, async ({ page }) => {
      await intercept(page, status);
      await page.goto("/contact", { waitUntil: "networkidle" });
      await fill(page, "Please keep this text.");
      await page.getByRole("button", { name: "Send message" }).click();
      const href = await failureLink(page).getAttribute("href");
      expect(href).toMatch(/^mailto:[^?]+@[^?]+\?subject=/);
      expect(decodeURIComponent(href!)).toContain("Please keep this text.");
      await expect(page.getByLabel("What’s on your mind?")).toHaveValue("Please keep this text.");
    });
  }

  test("offers the link when the network fails", async ({ page }) => {
    await page.route("**/api/contact", (route) => route.abort());
    await page.goto("/contact", { waitUntil: "networkidle" });
    await fill(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(failureLink(page)).toBeVisible();
  });

  test("shows no email link for a validation error", async ({ page }) => {
    await intercept(page, 400);
    await page.goto("/contact", { waitUntil: "networkidle" });
    await fill(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "couldn't send" })).toBeVisible();
    await expect(failureLink(page)).toHaveCount(0);
  });
});

test.describe("admin enquiries", () => {
  const url = process.env.DATABASE_URL;
  const secret = process.env.AUTH_SECRET;
  const local = !!url && /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  test.skip(!local || !secret, "needs the local database and AUTH_SECRET");

  const marker = `e2e-${Date.now()}@example.com`;
  let sql: postgres.Sql;

  test.beforeAll(async () => {
    sql = postgres(url!, { max: 1 });
    await sql`
      insert into contact_enquiry (name, email, organisation, message, utm_source, created_at)
      values ('E2E <b>Visitor</b>', ${marker}, 'E2E Org', 'Seeded unsent enquiry.', 'linkedin', now() - interval '1 hour')`;
  });
  test.afterAll(async () => {
    await sql`delete from contact_enquiry where email = ${marker}`;
    await sql.end();
  });

  test("signed-out visitors are sent to the login page", async ({ page }) => {
    await page.goto("/admin/enquiries");
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("lists an unsent enquiry and marks it handled without a reload", async ({ page, context }) => {
    const token = await new SignJWT({ admin: true })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    await context.addCookies([{ name: "archos_admin_session", value: token, url: BASE_URL }]);

    expect((await page.request.get("/api/health/enquiry")).status()).toBe(503);
    await page.goto("/admin/enquiries", { waitUntil: "networkidle" });
    const item = page.getByRole("listitem").filter({ hasText: marker });
    await expect(item).toContainText("E2E <b>Visitor</b>"); // shown as text, not markup
    await expect(item).toContainText("Source: linkedin");
    await expect(item).toContainText("Not emailed");
    await item.getByRole("button", { name: "Mark handled" }).click();
    await expect(item).toContainText("Handled");
    await expect(item.getByRole("button", { name: "Mark handled" })).toHaveCount(0);
  });
});
