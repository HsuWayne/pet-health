import { describe, expect, it } from "vitest";
import { decodeBase64Url, encodeBase64Url } from "@/domain/ics/base64url";

describe("base64url", () => {
  it("round-trips UTF-8 text with CRLF and uses only url-safe characters", () => {
    const text = "BEGIN:VCALENDAR\r\nSUMMARY:小黑:心絲蟲藥\r\nEND:VCALENDAR\r\n";
    const encoded = encodeBase64Url(text);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeBase64Url(encoded)).toBe(text);
  });

  it("rejects input that is not base64url", () => {
    expect(() => decodeBase64Url("not valid!")).toThrow();
  });
});
