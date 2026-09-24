import { describe, expect, it } from "vitest";
import { extractInviteToken } from "./invite";

const tok = "a".repeat(43);

describe("extractInviteToken", () => {
  it("reads a token out of a join URL or a bare token", () => {
    expect(extractInviteToken(`https://pet-health.pet-health.workers.dev/join/${tok}`)).toBe(tok);
    expect(extractInviteToken(` ${tok} \n`)).toBe(tok);
    expect(extractInviteToken(`/join/${tok}?x=1`)).toBe(tok);
  });
  it("rejects anything else", () => {
    expect(extractInviteToken("")).toBeNull();
    expect(extractInviteToken("https://example.com/")).toBeNull();
    expect(extractInviteToken("short")).toBeNull();
  });
});
