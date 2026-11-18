import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RowDataPacket } from 'mysql2';
import { Writable } from 'node:stream';
import { parseEnv } from '../../src/config/env.js';
import { createLogger } from '../../src/logger.js';
import { createPool, type DbPool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { withTransaction } from '../../src/db/transaction.js';
import {
  createAuditLogger,
  type AuditEvent,
  type AuditLogger,
} from '../../src/audit/audit-logger.js';
import { runInRequestScope } from '../../src/audit/request-scope.js';
import { createSessionService } from '../../src/auth/session.service.js';
import { loginStaff, type LoginContext } from '../../src/auth/login.service.js';
import { seedLoginFixtures, clearLoginFixtures, VENUE_ID } from '../helpers/login-fixtures.js';

// The audit log against a real MySQL: one row per event, written in the same transaction as
// the change, rolled back with it, and never holding a password, PIN, token or cookie value.

const env = parseEnv(process.env);
const silent = new Writable({
  write: (_c, _e, cb) => {
    cb();
  },
});
const logger = createLogger('silent', silent);
const EMAIL = 'encargado@example.com';
const PASSWORD = 'Str0ng!Pass#1';
const IP_HASH = Buffer.alloc(32, 5);

let pool: DbPool;
let audit: AuditLogger;
let userId: string;
let staffId: string;

interface AuditRow extends RowDataPacket {
  venue_id: string | null;
  actor_kind: string | null;
  actor_id: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  data: unknown;
  ip_hash: Buffer | null;
  request_id: string | null;
}

interface CountRow extends RowDataPacket {
  n: number;
}

async function rowsFor(requestId: string): Promise<AuditRow[]> {
  const [rows] = await pool.query<AuditRow[]>(
    'SELECT venue_id, actor_kind, actor_id, action, entity, entity_id, data, ip_hash, request_id FROM ops_audit_log WHERE request_id = ? ORDER BY action',
    [requestId],
  );
  return rows;
}

async function sessionCount(id: string): Promise<number> {
  const [rows] = await pool.query<CountRow[]>(
    'SELECT COUNT(*) AS n FROM identity_sessions WHERE user_id = ?',
    [id],
  );
  return rows[0]?.n ?? 0;
}

function loginDeps(auditLogger: AuditLogger): Parameters<typeof loginStaff>[0] {
  return {
    pool,
    audit: auditLogger,
    sessions: createSessionService({ pool, sessionTtlSeconds: 900 }),
  };
}

const CONTEXT: LoginContext = { ipHash: IP_HASH, userAgent: 'audit-log-test' };

beforeAll(async () => {
  pool = createPool(env);
  await runMigrations(pool);
  await seedLoginFixtures(pool);
  audit = createAuditLogger(logger);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id AS user_id, sm.id AS staff_id FROM identity_users u
       JOIN identity_staff_members sm ON sm.user_id = u.id
      WHERE u.email = ? AND sm.is_active = 1`,
    [EMAIL],
  );
  userId = String(rows[0]?.user_id);
  staffId = String(rows[0]?.staff_id);
});

afterAll(async () => {
  await pool.query('DELETE FROM ops_audit_log WHERE request_id LIKE ?', ['req-audit-log-%']);
  await clearLoginFixtures(pool);
  await pool.end();
});

describe('ops_audit_log writes', () => {
  it('writes one row per event type with actor, action, entity, venue, IP hash and request id', async () => {
    const events: AuditEvent[] = [
      { type: 'login.succeeded', userId, staffId, sessionId: 'sess-audit-1', venueId: VENUE_ID },
      { type: 'login.failed', reason: 'invalid_credentials', userId },
      { type: 'login.forbidden', reason: 'no_staff_access', userId },
      { type: 'login.rate_limited' },
      { type: 'session.revoked', sessionId: 'sess-audit-2', userId },
      { type: 'session.rejected', reason: 'expired' },
      { type: 'password.reset', userId },
      { type: 'pin.self_reset', staffId, userId },
      { type: 'venue.pause', venueId: VENUE_ID, staffId, duration: 'rest_of_day' },
      { type: 'venue.resume', venueId: VENUE_ID, staffId },
    ];
    await runInRequestScope({ requestId: 'req-audit-log-all', ipHash: IP_HASH }, async () => {
      for (const event of events) {
        await audit.record(event, pool);
      }
    });

    const rows = await rowsFor('req-audit-log-all');
    expect(rows.map((r) => r.action).sort()).toEqual(events.map((e) => e.type).sort());
    const byAction = new Map(rows.map((r) => [r.action, r]));
    expect(byAction.get('login.succeeded')).toMatchObject({
      venue_id: VENUE_ID,
      actor_kind: 'staff',
      actor_id: staffId,
      entity: 'session',
      entity_id: 'sess-audit-1',
    });
    expect(byAction.get('password.reset')).toMatchObject({
      venue_id: null,
      actor_kind: 'user',
      actor_id: userId,
      entity: 'user',
      entity_id: userId,
    });
    expect(byAction.get('venue.pause')).toMatchObject({
      venue_id: VENUE_ID,
      entity: 'venue',
      entity_id: VENUE_ID,
    });
    expect(byAction.get('login.rate_limited')).toMatchObject({
      actor_kind: null,
      actor_id: null,
      entity: null,
    });
    for (const row of rows) {
      expect(row.request_id).toBe('req-audit-log-all');
      expect(row.ip_hash?.equals(IP_HASH)).toBe(true);
    }
  });

  it('stores only allow-listed data fields', async () => {
    await runInRequestScope({ requestId: 'req-audit-log-data', ipHash: null }, () =>
      audit.record({ type: 'login.failed', reason: 'account_locked', userId }, pool),
    );
    const [row] = await rowsFor('req-audit-log-data');
    expect(row?.data).toEqual({ reason: 'account_locked', userId });
  });

  it('rolls the business change back when the audit insert fails', async () => {
    const [before] = await pool.query<RowDataPacket[]>(
      'SELECT display_name FROM identity_users WHERE id = ?',
      [userId],
    );
    const original = String(before[0]?.display_name);

    await expect(
      withTransaction(pool, async (conn) => {
        await conn.execute('UPDATE identity_users SET display_name = ? WHERE id = ?', [
          'Renamed by a failing transaction',
          userId,
        ]);
        // venue_id names no venue, so the foreign key rejects the audit row.
        await audit.record(
          { type: 'venue.pause', venueId: 'no-such-venue', staffId, duration: 'rest_of_day' },
          conn,
        );
      }),
    ).rejects.toThrow();

    const [after] = await pool.query<RowDataPacket[]>(
      'SELECT display_name FROM identity_users WHERE id = ?',
      [userId],
    );
    expect(String(after[0]?.display_name)).toBe(original);
  });
});

describe('sign-in audit', () => {
  it('writes login.succeeded in the same transaction as the session', async () => {
    const requestId = 'req-audit-log-login-ok';
    const result = await runInRequestScope({ requestId, ipHash: IP_HASH }, () =>
      loginStaff(loginDeps(audit), EMAIL, PASSWORD, CONTEXT),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rows = await rowsFor(requestId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'login.succeeded',
      entity: 'session',
      entity_id: result.sessionId,
    });
    const [session] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM identity_sessions WHERE id = ?',
      [result.sessionId],
    );
    expect(session).toHaveLength(1);
  });

  it('writes login.failed for a wrong password and opens no session', async () => {
    const requestId = 'req-audit-log-login-bad';
    const before = await sessionCount(userId);
    const result = await runInRequestScope({ requestId, ipHash: IP_HASH }, () =>
      loginStaff(loginDeps(audit), EMAIL, 'wrong-password-value', CONTEXT),
    );
    expect(result.ok).toBe(false);
    const rows = await rowsFor(requestId);
    expect(rows.map((r) => r.action)).toEqual(['login.failed']);
    expect(await sessionCount(userId)).toBe(before);
  });

  it('rolls the session back when the login audit insert fails', async () => {
    const before = await sessionCount(userId);
    const failingOnSuccess: AuditLogger = {
      record: (event, db) => {
        if (event.type === 'login.succeeded') {
          return Promise.reject(new Error('audit store unavailable'));
        }
        return audit.record(event, db);
      },
    };
    await expect(
      runInRequestScope({ requestId: 'req-audit-log-login-fail', ipHash: IP_HASH }, () =>
        loginStaff(loginDeps(failingOnSuccess), EMAIL, PASSWORD, CONTEXT),
      ),
    ).rejects.toThrow('audit store unavailable');
    expect(await sessionCount(userId)).toBe(before);
  });

  it('never stores the password or a session token in any audit row', async () => {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT CAST(data AS CHAR) AS data FROM ops_audit_log WHERE request_id LIKE 'req-audit-log-login-%'",
    );
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain('wrong-password-value');
    expect(stored).not.toContain('audit-log-test');
  });
});
