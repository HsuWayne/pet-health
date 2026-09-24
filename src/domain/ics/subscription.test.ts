import { describe, expect, it } from "vitest";
import { decodeBase64Url } from "@/domain/ics/base64url";
import { MAX_SUBSCRIPTION_URL_CHARS, subscriptionUrls } from "@/domain/ics/subscription";

describe("subscriptionUrls", () => {
  it("builds webcal and https URLs that carry the calendar", () => {
    const ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";
    const { webcal, https, tooLong } = subscriptionUrls(ics, "pet-health.example.com");
    expect(webcal.startsWith("webcal://pet-health.example.com/ics?d=")).toBe(true);
    expect(https.startsWith("https://pet-health.example.com/ics?d=")).toBe(true);
    expect(decodeBase64Url(https.split("d=")[1])).toBe(ics);
    expect(tooLong).toBe(false);
  });

  it("flags a calendar that no longer fits in a URL", () => {
    const { tooLong } = subscriptionUrls("X".repeat(MAX_SUBSCRIPTION_URL_CHARS), "h");
    expect(tooLong).toBe(true);
  });
});
