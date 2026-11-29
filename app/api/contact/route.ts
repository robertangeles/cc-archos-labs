import { z } from "zod";
import { parseTags } from "../../../lib/campaign-tags";
import { submitEnquiry } from "../../../lib/enquiry";
import { rateLimit, clientIpFromRequest } from "../../../lib/rate-limit";

export const runtime = "nodejs";

// CLAUDE.md: rate limit all API endpoints — max 100/IP/hour.
const RATE_LIMIT_PER_HOUR = 100;

// Field constraints. Tight enough to refuse abuse, generous enough for real
// enterprise enquiries. Plain-text body only — never render submitted content
// as HTML in the email we forward to ourselves.
const ContactSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: z.email({ error: "Enter a valid work email" }).max(254),
  organisation: z.string().trim().min(1, "Organisation is required").max(200),
  message: z.string().trim().min(10, "Tell us a little more").max(4000),
  // Honeypot. Real users don't fill this; bots usually do. Reject if present.
  website: z.string().max(0).optional(),
  // Campaign tags. Cleaned, never validated: a bad tag cannot block an enquiry.
  tags: z.unknown().optional(),
});

const SEND_FAILED = "We couldn't send your message right now. Please try again.";

export async function POST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limit = rateLimit(`contact:${ip}`, RATE_LIMIT_PER_HOUR);
  if (!limit.ok) {
    return Response.json(
      { ok: false, error: "Too many requests. Try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil((limit.resetAt - Date.now()) / 1000)),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: "Invalid request body." },
      { status: 400 },
    );
  }

  const parsed = ContactSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return Response.json(
      { ok: false, error: first?.message ?? "Invalid input." },
      { status: 400 },
    );
  }

  // Honeypot triggered — pretend success so bots don't probe.
  if (parsed.data.website) {
    return Response.json({ ok: true });
  }

  const { name, email, organisation, message, tags } = parsed.data;
  const result = await submitEnquiry({
    name,
    email,
    organisation,
    message,
    tags: parseTags(tags),
    ip,
  });

  switch (result) {
    case "sent":
      return Response.json({ ok: true });
    case "over-ceiling":
      return Response.json({ ok: false, error: SEND_FAILED }, { status: 429 });
    case "send-rejected":
      return Response.json({ ok: false, error: SEND_FAILED }, { status: 502 });
    case "send-crashed":
      return Response.json({ ok: false, error: SEND_FAILED }, { status: 500 });
  }
}
