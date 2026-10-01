import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";

// WebAuthn lives here only; the library is loaded when a passkey button is pressed, not at start-up.
export type PasskeyCreationOptions = PublicKeyCredentialCreationOptionsJSON;
export type PasskeyRequestOptions = PublicKeyCredentialRequestOptionsJSON;

export function passkeySupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/** The user dismissed the system sheet, or it timed out. */
function cancelled(err: unknown): boolean {
  return err instanceof Error && (err.name === "NotAllowedError" || err.name === "AbortError");
}

/** Null when the user cancels. An authenticator that already holds a credential rejects with InvalidStateError. */
export async function createPasskey(optionsJSON: PasskeyCreationOptions): Promise<RegistrationResponseJSON | null> {
  const { startRegistration } = await import("@simplewebauthn/browser");
  try {
    return await startRegistration({ optionsJSON });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** Null when the user cancels or the device has no passkey for this site. */
export async function getPasskey(optionsJSON: PasskeyRequestOptions): Promise<AuthenticationResponseJSON | null> {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  try {
    return await startAuthentication({ optionsJSON });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}
