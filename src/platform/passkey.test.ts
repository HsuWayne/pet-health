import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@simplewebauthn/browser", () => ({ startRegistration: vi.fn(), startAuthentication: vi.fn() }));
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { createPasskey, getPasskey, passkeySupported, type PasskeyCreationOptions, type PasskeyRequestOptions } from "@/platform/passkey";

const creation = { challenge: "c" } as PasskeyCreationOptions;
const request = { challenge: "c" } as PasskeyRequestOptions;

function named(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

describe("platform passkey", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(startRegistration).mockReset();
    vi.mocked(startAuthentication).mockReset();
  });

  it("reports support only when the browser has PublicKeyCredential", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(passkeySupported()).toBe(false);
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    expect(passkeySupported()).toBe(true);
  });

  it("passes the options through and returns the browser's response", async () => {
    vi.mocked(startRegistration).mockResolvedValue({ id: "new" } as never);
    vi.mocked(startAuthentication).mockResolvedValue({ id: "old" } as never);
    expect(await createPasskey(creation)).toEqual({ id: "new" });
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: creation });
    expect(await getPasskey(request)).toEqual({ id: "old" });
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: request });
  });

  it("turns a cancelled or timed-out prompt into null", async () => {
    for (const name of ["NotAllowedError", "AbortError"]) {
      vi.mocked(startRegistration).mockRejectedValue(named(name));
      vi.mocked(startAuthentication).mockRejectedValue(named(name));
      expect(await createPasskey(creation)).toBeNull();
      expect(await getPasskey(request)).toBeNull();
    }
  });

  it("lets every other failure through", async () => {
    vi.mocked(startRegistration).mockRejectedValue(named("InvalidStateError"));
    vi.mocked(startAuthentication).mockRejectedValue(named("SecurityError"));
    await expect(createPasskey(creation)).rejects.toMatchObject({ name: "InvalidStateError" });
    await expect(getPasskey(request)).rejects.toMatchObject({ name: "SecurityError" });
  });
});
