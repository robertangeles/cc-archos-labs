import { countStuckEnquiries } from "../../../../lib/enquiry";

// GET /api/health/enquiry
//
// Public, for an uptime monitor: 503 while any enquiry was saved more than 15
// minutes ago, never emailed and not marked handled. Returns a count only.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const stuck = await countStuckEnquiries();
    return Response.json({ ok: true, stuck }, { status: stuck ? 503 : 200 });
  } catch (err) {
    console.error("[health/enquiry] read failed:", err instanceof Error ? err.name : "unknown");
    return Response.json({ ok: false, error: "Could not read enquiries." }, { status: 500 });
  }
}
