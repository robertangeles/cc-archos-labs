import { describe, expect, it } from "vitest";
import { MAILTO_MESSAGE_LIMIT, buildMailto } from "./mailto";

const fields = { name: "Ada", organisation: "Engines & Co", message: "Line one\nbcc=x@y.com&subject=hi" };

describe("buildMailto", () => {
  it("encodes the typed text so it cannot add headers", () => {
    const { href, trimmed } = buildMailto("hello@example.com", fields);
    expect(trimmed).toBe(false);
    expect(href.startsWith("mailto:hello@example.com?subject=")).toBe(true);
    expect(href.split("&")).toHaveLength(2);
    expect(decodeURIComponent(href)).toContain("Engines & Co");
  });

  it("cuts a long message and says so", () => {
    const { href, trimmed } = buildMailto("hello@example.com", { ...fields, message: "z".repeat(4000) });
    expect(trimmed).toBe(true);
    expect(href.match(/z/g)).toHaveLength(MAILTO_MESSAGE_LIMIT);
  });

  it("survives a cut through the middle of an emoji", () => {
    const message = "a".repeat(MAILTO_MESSAGE_LIMIT - 1) + "\u{1F600}tail";
    expect(() => buildMailto("hello@example.com", { ...fields, message })).not.toThrow();
  });
});
