import { listEnquiries } from "../../../../lib/enquiry";
import { MarkHandledButton } from "./mark-handled-button";

export const dynamic = "force-dynamic";

const when = (date: Date) =>
  date.toLocaleString("en-AU", { timeZone: "Australia/Melbourne", dateStyle: "medium", timeStyle: "short" });

export default async function EnquiriesPage() {
  let enquiries: Awaited<ReturnType<typeof listEnquiries>> | null = null;
  try {
    enquiries = await listEnquiries();
  } catch (err) {
    console.error("[admin/enquiries] list failed:", err instanceof Error ? err.name : "unknown");
  }

  return (
    <section>
      <h1 className="text-headline text-ink md:text-display-md">Enquiries</h1>
      <p className="mt-4 max-w-[600px] text-base leading-[1.7] text-ink-subtle">
        Every contact form message, newest first (latest 200, kept for 365 days). Times are Melbourne.
      </p>

      {enquiries === null ? (
        <p role="alert" className="mt-12 text-sm text-semantic-error">
          Could not load enquiries.
        </p>
      ) : enquiries.length === 0 ? (
        <p className="mt-12 text-sm text-ink-subtle">No enquiries yet.</p>
      ) : (
        <ul className="mt-12 flex flex-col gap-y-4">
          {enquiries.map((e) => {
            const source = [e.utmSource, e.utmMedium, e.utmCampaign].filter(Boolean).join(" / ");
            return (
              <li key={e.id} className="rounded-lg border border-hairline bg-surface-1 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-ink">
                    {e.name} · {e.organisation}
                  </p>
                  <p className="text-sm text-ink-subtle">{when(e.createdAt)}</p>
                </div>
                <a href={`mailto:${e.email}`} className="text-sm text-primary break-all">
                  {e.email}
                </a>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-[1.7] text-ink-muted">{e.message}</p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="text-ink-subtle">
                    Source: {source || "none"} ·{" "}
                    {e.isEmailSent ? (
                      "Emailed"
                    ) : (
                      <span className="text-semantic-error">Not emailed</span>
                    )}
                    {e.handledAt ? ` · Handled ${when(e.handledAt)}` : ""}
                  </p>
                  {!e.isEmailSent && !e.handledAt ? <MarkHandledButton id={e.id} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
