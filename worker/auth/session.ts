export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  householdId: string | null;
  joinedAt: string | null;
  sessionId: string;
}
