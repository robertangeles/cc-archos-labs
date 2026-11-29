// PATCH /api/admin/enquiries/[id] — mark an enquiry handled, which stops the
// health check alerting on it.
//
// Gated by proxy.ts (admin session), like every /api/admin/** path.

import { z } from "zod";
import { assertSameOriginRequest, CsrfOriginError } from "../../../../../lib/auth/csrf";
import { markHandled } from "../../../../../lib/enquiry";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function fail(error: string, status: number) {
  return Response.json({ ok: false, error }, { status });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    assertSameOriginRequest(request);
  } catch (err) {
    if (err instanceof CsrfOriginError) return fail("Forbidden.", 403);
    throw err;
  }

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail("Invalid enquiry id.", 400);

  try {
    return (await markHandled(id))
      ? Response.json({ ok: true })
      : fail("Enquiry not found.", 404);
  } catch (err) {
    // Name only: a database error message can carry row values.
    console.error("[admin/enquiries PATCH] failed:", err instanceof Error ? err.name : "unknown");
    return fail("Could not update the enquiry.", 500);
  }
}
