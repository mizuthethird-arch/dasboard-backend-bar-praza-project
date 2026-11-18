import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createAuditLogger, type AuditEvent } from '../../src/audit/audit-logger.js';
import { createLogger } from '../../src/logger.js';
import type { Db } from '../../src/db/transaction.js';

interface ParsedLine {
  level: number;
  msg: string;
  audit?: boolean;
  event?: string;
  [key: string]: unknown;
}

interface Insert {
  sql: string;
  values: unknown[];
}

function setup(): {
  record: (event: AuditEvent) => Promise<void>;
  lines: () => ParsedLine[];
  raw: () => string;
  inserts: Insert[];
  failingRecord: (event: AuditEvent) => Promise<void>;
} {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  const logger = createLogger('debug', stream);
  const audit = createAuditLogger(logger);
  const inserts: Insert[] = [];
  const db = {
    execute: (sql: string, values: unknown[]) => {
      inserts.push({ sql, values });
      return Promise.resolve([{}, []]);
    },
  } as unknown as Db;
  const broken = {
    execute: () => Promise.reject(new Error('insert failed')),
  } as unknown as Db;
  return {
    record: (event) => audit.record(event, db),
    failingRecord: (event) => audit.record(event, broken),
    raw: () => chunks.join(''),
    inserts,
    lines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as ParsedLine),
  };
}

const INFO = 30;
const WARN = 40;

describe('createAuditLogger', () => {
  it('logs login.succeeded at info with explicit ids', async () => {
    const { record, lines } = setup();
    await record({ type: 'login.succeeded', userId: 'u1', staffId: 's1', sessionId: 'sess1' });
    const [line] = lines();
    expect(line).toMatchObject({
      level: INFO,
      msg: 'audit event',
      audit: true,
      event: 'login.succeeded',
      userId: 'u1',
      staffId: 's1',
      sessionId: 'sess1',
    });
    expect(line).not.toHaveProperty('type');
  });

  it('logs login.failed at warn, with and without userId', async () => {
    const { record, lines } = setup();
    await record({ type: 'login.failed', reason: 'invalid_credentials', userId: 'u2' });
    await record({ type: 'login.failed', reason: 'account_locked' });
    const [withUser, withoutUser] = lines();
    expect(withUser).toMatchObject({
      level: WARN,
      audit: true,
      event: 'login.failed',
      reason: 'invalid_credentials',
      userId: 'u2',
    });
    expect(withoutUser).toMatchObject({
      level: WARN,
      event: 'login.failed',
      reason: 'account_locked',
    });
    expect(withoutUser).not.toHaveProperty('userId');
  });

  it('logs login.forbidden at warn', async () => {
    const { record, lines } = setup();
    await record({ type: 'login.forbidden', reason: 'no_staff_access', userId: 'u3' });
    expect(lines()[0]).toMatchObject({
      level: WARN,
      audit: true,
      event: 'login.forbidden',
      reason: 'no_staff_access',
      userId: 'u3',
    });
  });

  it('logs login.rate_limited at warn with no details', async () => {
    const { record, lines } = setup();
    await record({ type: 'login.rate_limited' });
    const [line] = lines();
    expect(line).toMatchObject({ level: WARN, audit: true, event: 'login.rate_limited' });
    expect(line).not.toHaveProperty('userId');
    expect(line).not.toHaveProperty('reason');
  });

  it('logs session.revoked at info', async () => {
    const { record, lines } = setup();
    await record({ type: 'session.revoked', sessionId: 'sess2', userId: 'u4' });
    expect(lines()[0]).toMatchObject({
      level: INFO,
      audit: true,
      event: 'session.revoked',
      sessionId: 'sess2',
      userId: 'u4',
    });
  });

  it('logs session.rejected at warn for every reason', async () => {
    const { record, lines } = setup();
    await record({ type: 'session.rejected', reason: 'invalid_token' });
    await record({ type: 'session.rejected', reason: 'revoked' });
    await record({ type: 'session.rejected', reason: 'expired' });
    const reasons = lines().map((l) => [l.level, l.event, l['reason']]);
    expect(reasons).toEqual([
      [WARN, 'session.rejected', 'invalid_token'],
      [WARN, 'session.rejected', 'revoked'],
      [WARN, 'session.rejected', 'expired'],
    ]);
  });

  it('never leaks extra fields such as email, password, ip, cookie or token', async () => {
    const { record, raw, lines, inserts } = setup();
    const polluted = {
      type: 'login.succeeded',
      userId: 'u5',
      staffId: 's5',
      sessionId: 'sess5',
      email: 'leak@example.com',
      password: 'hunter2',
      ip: '10.0.0.1',
      cookie: 'sid=secret-cookie',
      token: 'tok-secret',
      userAgent: 'Mozilla/5.0 leak',
    } as unknown as AuditEvent;
    await record(polluted);
    const output = raw();
    expect(output).not.toContain('leak@example.com');
    expect(output).not.toContain('hunter2');
    expect(output).not.toContain('10.0.0.1');
    expect(output).not.toContain('secret-cookie');
    expect(output).not.toContain('tok-secret');
    expect(output).not.toContain('Mozilla');
    const [line] = lines();
    expect(line).toMatchObject({ userId: 'u5', staffId: 's5', sessionId: 'sess5' });
    expect(line).not.toHaveProperty('email');
    expect(line).not.toHaveProperty('ip');
    expect(line).not.toHaveProperty('cookie');
    const stored = JSON.stringify(inserts);
    expect(stored).not.toContain('hunter2');
    expect(stored).not.toContain('tok-secret');
    expect(stored).not.toContain('leak@example.com');
  });

  it('writes one row per event through the given connection', async () => {
    const { record, inserts } = setup();
    await record({ type: 'password.reset', userId: 'u6' });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.sql).toContain('INSERT INTO ops_audit_log');
    expect(inserts[0]?.values).toEqual([
      expect.any(String),
      null,
      'user',
      'u6',
      'password.reset',
      'user',
      'u6',
      '{"userId":"u6"}',
      null,
      null,
    ]);
  });

  it('records the venue, actor and entity of a venue pause', async () => {
    const { record, inserts } = setup();
    await record({ type: 'venue.pause', venueId: 'v1', staffId: 's7', duration: 'rest_of_day' });
    expect(inserts[0]?.values.slice(1, 7)).toEqual([
      'v1',
      'staff',
      's7',
      'venue.pause',
      'venue',
      'v1',
    ]);
  });

  it('propagates a failed insert so the caller transaction can roll back', async () => {
    const { failingRecord, lines } = setup();
    await expect(failingRecord({ type: 'password.reset', userId: 'u8' })).rejects.toThrow(
      'insert failed',
    );
    expect(lines()).toEqual([]);
  });

  it('throws on an unknown event type at runtime', async () => {
    const { record } = setup();
    await expect(record({ type: 'bogus' } as unknown as AuditEvent)).rejects.toThrow(
      'Unknown audit event type',
    );
  });
});
