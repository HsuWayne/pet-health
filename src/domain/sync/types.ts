export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AccountHousehold {
  id: string;
  name: string;
  joinedAt: string;
  icsToken: string;
}

/** GET /api/me */
export interface AccountInfo {
  user: AccountUser;
  household: AccountHousehold | null;
}

/** Every non-2xx API response body. */
export interface ApiErrorBody {
  error: string;
  message?: string;
}

export type InviteMode = "join" | "new";
export type InviteStatus = "valid" | "expired" | "used" | "revoked" | "not_found";

export interface InviteCreated {
  token: string;
  url: string;
  expiresAt: string;
}

export interface InvitePending {
  token: string;
  mode: InviteMode;
  expiresAt: string;
}

/** GET /api/invites/:token (public). */
export interface InviteInfo {
  mode: InviteMode;
  inviterName: string;
  householdName?: string;
  status: InviteStatus;
}
