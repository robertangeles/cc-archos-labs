import { type NextRequest, NextResponse } from "next/server";
import { purgeOldEnquiries } from "../../../../lib/enquiry";
import { purgeInactiveLeads } from "../../../../lib/retention/purge-inactive-leads";

// POST /api/cron/purge-inactive-leads
//
// Daily Render Cron hits this endpoint to enforce the 24-month inactivity
// window on lead accounts (per /privacy). Deletes the lead row plus all
// linked assessment_session + report_output + share_token + magic_link_token
// rows for leads with no activity in 24 months.
//
// The same run deletes contact enquiries older than 365 days. Each deletion runs
// even if the other fails.
//
// Auth is the shared Bearer CRON_SECRET — every other caller is rejected
// with 401. Idempotent: rerunning the same day finds zero candidates.

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected || expected.length < 16) {
    console.error(
      "[cron/purge-inactive-leads] CRON_SECRET not set or too short",
    );
    return NextResponse.json(
      { ok: false, error: "Cron not configured." },
      { status: 503 },
    );
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const presented = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (presented !== expected) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  const runStart = Date.now();
  const now = new Date();
  const [leads, enquiries] = await Promise.allSettled([
    purgeInactiveLeads({ now }),
    purgeOldEnquiries(now),
  ]);
  if (leads.status === "rejected") {
    console.error("[cron/purge-inactive-leads] purge failed:", leads.reason);
  }
  if (enquiries.status === "rejected") {
    const reason = enquiries.reason;
    console.error(
      "[cron/purge-inactive-leads] enquiry purge failed:",
      reason instanceof Error ? reason.name : "unknown",
    );
  }
  if (leads.status === "rejected" || enquiries.status === "rejected") {
    return NextResponse.json(
      { ok: false, error: "Purge failed." },
      { status: 500 },
    );
  }
  return NextResponse.json({
    ok: true,
    leadsDeleted: leads.value.leadsDeleted,
    sessionsDeleted: leads.value.sessionsDeleted,
    enquiriesDeleted: enquiries.value,
    cutoffAt: leads.value.cutoffAt,
    durationMs: Date.now() - runStart,
  });
}
