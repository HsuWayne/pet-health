import { toast } from "sonner";
import { api, ApiError, NetworkError, setUnauthorizedHandler } from "@/data/api";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { AccountHousehold, AccountInfo, AccountUser } from "@/domain/sync/types";
import { assignLocation } from "@/platform/navigate";
import { getPasskey, type PasskeyRequestOptions } from "@/platform/passkey";

export type AccountState =
  | { status: "unknown" }
  | { status: "signedOut" }
  | { status: "noHousehold"; user: AccountUser }
  | { status: "ready"; user: AccountUser; household: AccountHousehold };

function fromInfo(info: AccountInfo): AccountState {
  return info.household ? { status: "ready", user: info.user, household: info.household } : { status: "noHousehold", user: info.user };
}

let state: AccountState = { status: "unknown" };
let initialised = false;
let signingOut = false; // a 401 from the logout call is not an expiry
const listeners = new Set<() => void>();

function set(next: AccountState): void {
  state = next;
  listeners.forEach((cb) => cb());
}

async function useCache(): Promise<void> {
  const cached = await settingsRepo.get<AccountInfo | null>(SETTING_KEYS.account, null);
  set(cached ? fromInfo(cached) : { status: "signedOut" });
}

/** Ends the session through `call`; an already-expired session (401) counts as signed out. */
async function endSession(call: () => Promise<unknown>): Promise<void> {
  signingOut = true;
  try {
    try {
      await call();
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) throw err;
    }
    await settingsRepo.remove(SETTING_KEYS.account);
    set({ status: "signedOut" });
  } finally {
    signingOut = false;
  }
}

export const accountStore = {
  get(): AccountState {
    return state;
  },

  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  async refresh(): Promise<AccountState> {
    try {
      const info = await api.get<AccountInfo>("/api/me");
      await settingsRepo.set(SETTING_KEYS.account, info);
      set(fromInfo(info));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await this.expire();
      else if (err instanceof NetworkError || err instanceof ApiError) await useCache(); // offline, SPA fallback, or a server error: keep what we knew
      else throw err;
    }
    return state;
  },

  /** 401 anywhere: the session is gone. Sync stops through the store's subscribers. */
  async expire(): Promise<void> {
    // Flip state before awaiting so the global 401 handler and refresh()'s own 401 path cannot both toast.
    const wasSignedIn = state.status === "ready" || state.status === "noHousehold";
    set({ status: "signedOut" });
    if (wasSignedIn && !signingOut) toast.error("登入已過期,請重新登入");
    await settingsRepo.remove(SETTING_KEYS.account);
  },

  /** Full-page navigation: Google's consent screen must not open inside a fetch. */
  signIn(returnPath: string): void {
    assignLocation(`/api/auth/google/start?return=${encodeURIComponent(returnPath)}`);
  },

  /** False when the user cancels the system prompt; a rejected passkey or a network failure throws. */
  async signInWithPasskey(): Promise<boolean> {
    const options = await api.post<PasskeyRequestOptions>("/api/auth/passkey/options");
    const response = await getPasskey(options);
    if (!response) return false;
    const info = await api.post<AccountInfo>("/api/auth/passkey/verify", response);
    await settingsRepo.set(SETTING_KEYS.account, info);
    set(fromInfo(info));
    return true;
  },

  async signOut(): Promise<void> {
    await endSession(() => api.post("/api/auth/logout"));
  },

  /** Every device, this one included. Local data stays. */
  async signOutAll(): Promise<void> {
    await endSession(() => api.post("/api/auth/logout-all"));
  },

  /**
   * Deletes the server account; local data stays. Unlike signing out, a 401 is a failure: nothing
   * was deleted, so it is thrown (the store is already signedOut through the 401 handler).
   */
  async deleteAccount(): Promise<void> {
    signingOut = true; // other requests may 401 until the state is signedOut; that is not an expiry
    try {
      await api.delete("/api/me");
      await settingsRepo.remove(SETTING_KEYS.account);
      set({ status: "signedOut" });
    } finally {
      signingOut = false;
    }
  },

  /** Called once from the router root; returns the cleanup. */
  init(): () => void {
    if (initialised) return () => {};
    initialised = true;
    setUnauthorizedHandler(() => void this.expire());
    const onVisible = () => {
      if (document.visibilityState === "visible") void this.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    void this.refresh();
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      setUnauthorizedHandler(undefined);
      initialised = false;
    };
  },

  resetForTests(): void {
    state = { status: "unknown" };
    listeners.clear();
    initialised = false;
    signingOut = false;
  },
};
