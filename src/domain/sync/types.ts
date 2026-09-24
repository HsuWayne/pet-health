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
