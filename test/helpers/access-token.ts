import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import type { Env } from '../../src/config/env.js';
import type { DbPool } from '../../src/db/pool.js';
import { importSigningKey } from '../../src/auth/signing-keys.js';
import { signStaffAccessToken } from '../../src/auth/staff-token.js';

/** Signs the staff access token bp-identity would issue for the active staff member with this email. */
export async function accessTokenFor(pool: DbPool, env: Env, email: string): Promise<string> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id AS user_id, s.id AS staff_id, s.venue_id, r.key AS role
       FROM identity_users u
       JOIN identity_staff_members s ON s.user_id = u.id
       JOIN identity_roles r ON r.id = s.role_id
      WHERE u.email = ? AND s.is_active = 1`,
    [email],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`no active staff member for ${email}`);
  return signStaffAccessToken(
    {
      sub: String(row['user_id']),
      sid: randomUUID(),
      stf: String(row['staff_id']),
      vid: String(row['venue_id']),
      rol: String(row['role']),
      amr: 'password',
    },
    {
      keys: env.signingKeys.map(importSigningKey),
      activeKid: env.JWT_ACTIVE_KID,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE_STAFF,
      clockSkewSeconds: env.JWT_CLOCK_SKEW_SECONDS,
    },
    env.STAFF_ACCESS_TTL_SECONDS,
  );
}
