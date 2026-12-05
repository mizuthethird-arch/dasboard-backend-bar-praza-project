/**
 * Reads the revoked sessions that bp-identity writes to Valkey (revoked:sid:<id>). A failure
 * rejects, so a request that cannot be checked is refused.
 */
export function revokedSessions(store: { exists(key: string): Promise<number> }) {
  return async (sessionId: string): Promise<boolean> =>
    (await store.exists(`revoked:sid:${sessionId}`)) === 1;
}
