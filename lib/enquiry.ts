import "server-only";
import { and, count, desc, eq, gte, isNull, lt } from "drizzle-orm";
import type { CampaignTags } from "./campaign-tags";
import { getDb } from "./db";
import { contactEnquiry } from "./db/schema";
import { getIntegrationConfig } from "./integration-config";
import { getResend } from "./resend";

// The only reader and writer of contact_enquiry.
//
//   save (≤5s) ──fails──> log, carry on
//     │
//   send (≤10s) ──fails──> row stays unsent; visitor gets the email link;
//     │                    health check alerts after 15 minutes
//   mark sent ──fails──> log; row looks unsent, so a person checks it
//
// No transaction spans the send: the app holds a single database connection.
// Logs carry the error class only, never the sender's details or message.

export const ENQUIRY_HOURLY_CEILING = 60;
export const ENQUIRY_RETENTION_DAYS = 365; // coupled to the /privacy page text
const SAVE_TIMEOUT_MS = 5_000;
const SEND_TIMEOUT_MS = 10_000;
const STUCK_AFTER_MS = 15 * 60_000;
const ADMIN_LIST_LIMIT = 200;

export interface EnquiryInput {
  name: string;
  email: string;
  organisation: string;
  message: string;
  tags: CampaignTags;
  ip: string;
}

export type SubmitResult = "sent" | "send-rejected" | "send-crashed" | "over-ceiling";

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("TimeoutError")), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

function logFailure(step: string, err: unknown, id?: string) {
  const reason = err instanceof Error ? (err.message === "TimeoutError" ? err.message : err.name) : "unknown";
  console.error(`[enquiry] ${step} failed: ${reason}${id ? ` (enquiry ${id})` : ""}`);
}

async function save(input: EnquiryInput): Promise<string | "over-ceiling"> {
  const db = getDb();
  const [recent] = await db
    .select({ total: count() })
    .from(contactEnquiry)
    .where(gte(contactEnquiry.createdAt, new Date(Date.now() - 3_600_000)));
  if (recent.total >= ENQUIRY_HOURLY_CEILING) return "over-ceiling";

  const [row] = await db
    .insert(contactEnquiry)
    .values({
      name: input.name,
      email: input.email,
      organisation: input.organisation,
      message: input.message,
      utmSource: input.tags.source ?? null,
      utmMedium: input.tags.medium ?? null,
      utmCampaign: input.tags.campaign ?? null,
    })
    .returning({ id: contactEnquiry.id });
  return row.id;
}

// Where contact form submissions are delivered. Falls back to a fixed address
// only if neither the integrations panel nor the env var has one, so a
// misconfiguration never black-holes a real enquiry.
async function recipient(): Promise<string> {
  try {
    const config = await getIntegrationConfig();
    if (config.contactRecipientEmail) return config.contactRecipientEmail;
  } catch (err) {
    logFailure("recipient lookup", err);
  }
  return process.env.CONTACT_RECIPIENT_EMAIL ?? "rob.angeles@archoslabs.xyz";
}

function emailText(input: EnquiryInput): string {
  const source = [input.tags.source, input.tags.medium, input.tags.campaign].filter(Boolean).join(" / ");
  // Plain text only: user input is never interpolated into HTML.
  return [
    `New enquiry from archoslabs.xyz`,
    ``,
    `Name:         ${input.name}`,
    `Email:        ${input.email}`,
    `Organisation: ${input.organisation}`,
    ...(source ? [`Source:       ${source}`] : []),
    ``,
    `Message:`,
    input.message,
    ``,
    `--`,
    `Source IP:    ${input.ip}`,
    `Submitted:    ${new Date().toISOString()}`,
  ].join("\n");
}

async function send(input: EnquiryInput): Promise<"sent" | "send-rejected"> {
  const to = await recipient();
  const { resend, from } = await getResend();
  const result = await resend.emails.send({
    from,
    to,
    replyTo: input.email,
    subject: `Archos Labs enquiry — ${input.name} (${input.organisation})`,
    text: emailText(input),
  });
  if (result.error) {
    console.error(`[enquiry] send rejected: ${result.error.name}`);
    return "send-rejected";
  }
  return "sent";
}

export async function submitEnquiry(
  input: EnquiryInput,
  timeouts: { saveTimeoutMs?: number; sendTimeoutMs?: number } = {},
): Promise<SubmitResult> {
  const saveMs = timeouts.saveTimeoutMs ?? SAVE_TIMEOUT_MS;

  let id: string | undefined;
  try {
    const saved = await within(saveMs, (async () => save(input))());
    if (saved === "over-ceiling") return saved;
    id = saved;
  } catch (err) {
    logFailure("save", err);
  }

  let result: "sent" | "send-rejected";
  try {
    result = await within(timeouts.sendTimeoutMs ?? SEND_TIMEOUT_MS, send(input));
  } catch (err) {
    logFailure("send", err, id);
    return "send-crashed";
  }

  if (result === "sent" && id) {
    try {
      await within(
        saveMs,
        (async () =>
          getDb()
            .update(contactEnquiry)
            .set({ isEmailSent: true, updatedAt: new Date() })
            .where(eq(contactEnquiry.id, id)))(),
      );
    } catch (err) {
      logFailure("mark sent", err, id);
    }
  }
  return result;
}

export function listEnquiries() {
  return getDb()
    .select({
      id: contactEnquiry.id,
      name: contactEnquiry.name,
      email: contactEnquiry.email,
      organisation: contactEnquiry.organisation,
      message: contactEnquiry.message,
      isEmailSent: contactEnquiry.isEmailSent,
      handledAt: contactEnquiry.handledAt,
      utmSource: contactEnquiry.utmSource,
      utmMedium: contactEnquiry.utmMedium,
      utmCampaign: contactEnquiry.utmCampaign,
      createdAt: contactEnquiry.createdAt,
    })
    .from(contactEnquiry)
    .orderBy(desc(contactEnquiry.createdAt))
    .limit(ADMIN_LIST_LIMIT);
}

/** True when the enquiry exists. */
export async function markHandled(id: string): Promise<boolean> {
  const now = new Date();
  const updated = await getDb()
    .update(contactEnquiry)
    .set({ handledAt: now, updatedAt: now })
    .where(eq(contactEnquiry.id, id))
    .returning({ id: contactEnquiry.id });
  return updated.length > 0;
}

/** Saved but never emailed, unhandled, and older than 15 minutes. */
export async function countStuckEnquiries(now = new Date()): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(contactEnquiry)
    .where(
      and(
        eq(contactEnquiry.isEmailSent, false),
        isNull(contactEnquiry.handledAt),
        lt(contactEnquiry.createdAt, new Date(now.getTime() - STUCK_AFTER_MS)),
      ),
    );
  return row.total;
}

export async function purgeOldEnquiries(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ENQUIRY_RETENTION_DAYS * 86_400_000);
  const deleted = await getDb()
    .delete(contactEnquiry)
    .where(lt(contactEnquiry.createdAt, cutoff))
    .returning({ id: contactEnquiry.id });
  return deleted.length;
}
