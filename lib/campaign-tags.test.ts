import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TAG_MAX_LENGTH,
  captureTags,
  clearTags,
  cleanTag,
  readTags,
  tagsFromSearch,
} from "./campaign-tags";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function visit(search: string) {
  (window as unknown as { location: { search: string } }).location.search = search;
}

beforeEach(() => {
  vi.stubGlobal("window", { location: { search: "" } });
  vi.stubGlobal("sessionStorage", memoryStorage());
  vi.stubGlobal("localStorage", memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

describe("cleanTag", () => {
  it("cuts a long value instead of rejecting it", () => {
    expect(cleanTag("a".repeat(500))).toHaveLength(TAG_MAX_LENGTH);
  });
  it.each([undefined, null, 7, {}, "", "   "])("drops %j", (v) => {
    expect(cleanTag(v)).toBeNull();
  });
});

describe("tagsFromSearch", () => {
  it("reads the five campaign tags", () => {
    expect(tagsFromSearch("?utm_source=x&utm_medium=post&utm_campaign=c&utm_content=a&utm_term=b")).toEqual({
      source: "x",
      medium: "post",
      campaign: "c",
      content: "a",
      term: "b",
    });
  });
  it("returns null for an untagged address", () => {
    expect(tagsFromSearch("?name=Ada")).toBeNull();
  });
});

describe("capture and read", () => {
  it("remembers the landing tags on a later untagged page", () => {
    visit("?utm_source=linkedin&utm_campaign=case-1");
    captureTags();
    visit("");
    expect(readTags()).toEqual({ source: "linkedin", campaign: "case-1" });
  });

  it("lets the latest tagged address replace what was stored", () => {
    visit("?utm_source=x");
    captureTags();
    visit("?utm_source=linkedin");
    expect(readTags()).toEqual({ source: "linkedin" });
    captureTags();
    visit("");
    expect(readTags()).toEqual({ source: "linkedin" });
  });

  it("stores and returns nothing after the visitor rejected cookies", () => {
    localStorage.setItem("archos_consent", "denied");
    visit("?utm_source=x");
    captureTags();
    expect(readTags()).toEqual({});
    expect(sessionStorage.getItem("archos_campaign_tags")).toBeNull();
  });

  it("forgets stored tags on clearTags", () => {
    visit("?utm_source=x");
    captureTags();
    clearTags();
    visit("");
    expect(readTags()).toEqual({});
  });

  it("still works from the address when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
    visit("?utm_source=x");
    expect(() => captureTags()).not.toThrow();
    expect(readTags()).toEqual({ source: "x" });
    visit("");
    expect(readTags()).toEqual({});
  });

  it("ignores a corrupt stored value", () => {
    sessionStorage.setItem("archos_campaign_tags", "{not json");
    expect(readTags()).toEqual({});
  });
});
