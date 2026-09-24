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

export const SYNC_TABLES = ["pets", "records", "schedules"] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/** One client row in transit; `data` is the whole row minus the client-only `dirty` and `rev`. */
export interface SyncRow {
  table: SyncTable;
  id: string;
  updatedAt: string;
  deletedAt?: string;
  data: Record<string, unknown>;
}

export type ServerRow = SyncRow & { rev: number };

export interface PushRequest {
  rows: SyncRow[];
}

export interface PushAccepted {
  table: SyncTable;
  id: string;
  rev: number;
}

export interface PushDeduped {
  table: SyncTable;
  localId: string;
  serverId: string;
}

export interface PushResponse {
  accepted: PushAccepted[];
  replaced: ServerRow[];
  deduped: PushDeduped[];
}

export interface PullResponse {
  rows: ServerRow[];
  nextCursor: number;
  done: boolean;
}

export const PUSH_LIMIT = 500;
export const PULL_LIMIT = 500;
