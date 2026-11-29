// Campaign (UTM) tags: which of our links brought a visitor, kept for the browser
// session and sent with a contact or booking submission. Client-safe.
//
// A bad tag is cut or dropped here and on the server; it never blocks a
// submission. A visitor who chose "Reject" on the cookie banner has nothing
// stored or sent.

import { CONSENT_KEY } from "../components/analytics/consent";

export const TAG_MAX_LENGTH = 160;
const STORAGE_KEY = "archos_campaign_tags";
const NAMES = ["source", "medium", "campaign", "content", "term"] as const;

export type CampaignTags = Partial<Record<(typeof NAMES)[number], string>>;

export function cleanTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, TAG_MAX_LENGTH) || null;
}

function pickTags(read: (name: string) => unknown): CampaignTags | null {
  const tags: CampaignTags = {};
  for (const name of NAMES) {
    const value = cleanTag(read(name));
    if (value) tags[name] = value;
  }
  return Object.keys(tags).length ? tags : null;
}

/** Server side: keep whatever is usable from an untrusted object, drop the rest. */
export function parseTags(value: unknown): CampaignTags {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;
  return pickTags((name) => record[name]) ?? {};
}

export function tagsFromSearch(search: string): CampaignTags | null {
  const params = new URLSearchParams(search);
  return pickTags((name) => params.get(`utm_${name}`));
}

function rejected(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === "denied";
  } catch {
    return false;
  }
}

export function clearTags(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was stored.
  }
}

/** Remember the tags on the current address, if it has any. */
export function captureTags(): void {
  if (rejected()) return clearTags();
  const tags = tagsFromSearch(window.location.search);
  if (!tags) return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // Storage blocked: the address still carries the tags on this page.
  }
}

/** Tags to send with a submission. The current address wins over storage. */
export function readTags(): CampaignTags {
  if (rejected()) return {};
  const fromAddress = tagsFromSearch(window.location.search);
  if (fromAddress) return fromAddress;
  try {
    return parseTags(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return {};
  }
}
