"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function MarkHandledButton({ id }: { id: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, startTransition] = useTransition();

  async function mark() {
    setSaving(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/admin/enquiries/${id}`, { method: "PATCH" });
      if (!res.ok) throw new Error(String(res.status));
      startTransition(() => router.refresh());
    } catch {
      setFailed(true);
    }
    setSaving(false);
  }

  return (
    <span className="flex items-center gap-x-3">
      {failed ? (
        <span role="alert" className="text-semantic-error">
          Could not update. Try again.
        </span>
      ) : null}
      <button
        type="button"
        onClick={mark}
        disabled={saving || refreshing}
        className="rounded-md border border-hairline px-4 py-2 text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
      >
        {saving || refreshing ? "Saving…" : "Mark handled"}
      </button>
    </span>
  );
}
