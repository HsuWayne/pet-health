import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

// Just enough CBOR for a COSE key and a "none" attestation object.
function head(major: number, n: number): Uint8Array {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  return Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
}
const cborInt = (n: number) => (n >= 0 ? head(0, n) : head(1, -1 - n));
const cborBytes = (b: Uint8Array) => concat(head(2, b.length), b);
const cborText = (s: string) => concat(head(3, enc.encode(s).length), enc.encode(s));
const cborMap = (entries: Uint8Array[][]) => concat(head(5, entries.length), ...entries.flat());

/** WebCrypto signs as r||s; WebAuthn carries ASN.1 DER. */
function derSignature(raw: Uint8Array): Uint8Array {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    const v = bytes[i] & 0x80 ? concat(Uint8Array.of(0), bytes.slice(i)) : bytes.slice(i);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

const counterBytes = (n: number) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

export interface SoftAuthenticator {
  /** The credential id, base64url. */
  id: string;
  register(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
  /** `rpId` signs for another relying party than the one the credential was made for. */
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, counter?: number, rpId?: string): Promise<AuthenticationResponseJSON>;
}

/** An ES256 platform authenticator in software: one credential, "none" attestation, user verified. */
export async function createSoftAuthenticator(opts: { rpId: string; origin: string }): Promise<SoftAuthenticator> {
  const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const id = b64url(credentialId);
  const rpIdHash = await sha256(enc.encode(opts.rpId));
  let userHandle: string | undefined;

  const clientData = (type: string, challenge: string) => enc.encode(JSON.stringify({ type, challenge, origin: opts.origin, crossOrigin: false }));

  return {
    id,
    async register(options) {
      userHandle = options.user.id;
      const cose = cborMap([
        [cborInt(1), cborInt(2)], // kty: EC2
        [cborInt(3), cborInt(-7)], // alg: ES256
        [cborInt(-1), cborInt(1)], // crv: P-256
        [cborInt(-2), cborBytes(fromB64url(jwk.x!))],
        [cborInt(-3), cborBytes(fromB64url(jwk.y!))],
      ]);
      // flags 0x45: user present | user verified | attested credential data
      const authData = concat(rpIdHash, Uint8Array.of(0x45), counterBytes(0), new Uint8Array(16), Uint8Array.of(0, credentialId.length), credentialId, cose);
      const attestationObject = cborMap([
        [cborText("fmt"), cborText("none")],
        [cborText("attStmt"), cborMap([])],
        [cborText("authData"), cborBytes(authData)],
      ]);
      return {
        id,
        rawId: id,
        type: "public-key",
        response: { clientDataJSON: b64url(clientData("webauthn.create", options.challenge)), attestationObject: b64url(attestationObject), transports: ["internal"] },
        clientExtensionResults: {},
        authenticatorAttachment: "platform",
      };
    },
    async authenticate(options, counter = 0, rpId) {
      const clientDataJSON = clientData("webauthn.get", options.challenge);
      // flags 0x05: user present | user verified
      const authData = concat(rpId ? await sha256(enc.encode(rpId)) : rpIdHash, Uint8Array.of(0x05), counterBytes(counter));
      const signed = concat(authData, await sha256(clientDataJSON));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, signed));
      return {
        id,
        rawId: id,
        type: "public-key",
        response: { clientDataJSON: b64url(clientDataJSON), authenticatorData: b64url(authData), signature: b64url(derSignature(raw)), userHandle },
        clientExtensionResults: {},
        authenticatorAttachment: "platform",
      };
    },
  };
}
