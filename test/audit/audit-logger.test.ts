import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createAuditLogger, type AuditEvent } from '../../src/audit/audit-logger.js';
import { createLogger } from '../../src/logger.js';

interface ParsedLine {
  level: number;
  msg: string;
  audit?: boolean;
  event?: string;
  [key: string]: unknown;
}

function setup(): {
  record: (event: AuditEvent) => void;
  lines: () => ParsedLine[];
  raw: () => string;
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
  return {
    record: (event) => {
      audit.record(event);
    },
    raw: () => chunks.join(''),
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
  it('logs login.succeeded at info with explicit ids', () => {
    const { record, lines } = setup();
    record({ type: 'login.succeeded', userId: 'u1', staffId: 's1', sessionId: 'sess1' });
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

  it('logs login.failed at warn, with and without userId', () => {
    const { record, lines } = setup();
    record({ type: 'login.failed', reason: 'invalid_credentials', userId: 'u2' });
    record({ type: 'login.failed', reason: 'account_locked' });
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

  it('logs login.forbidden at warn', () => {
    const { record, lines } = setup();
    record({ type: 'login.forbidden', reason: 'no_staff_access', userId: 'u3' });
    expect(lines()[0]).toMatchObject({
      level: WARN,
      audit: true,
      event: 'login.forbidden',
      reason: 'no_staff_access',
      userId: 'u3',
    });
  });

  it('logs login.rate_limited at warn with no details', () => {
    const { record, lines } = setup();
    record({ type: 'login.rate_limited' });
    const [line] = lines();
    expect(line).toMatchObject({ level: WARN, audit: true, event: 'login.rate_limited' });
    expect(line).not.toHaveProperty('userId');
    expect(line).not.toHaveProperty('reason');
  });

  it('logs session.revoked at info', () => {
    const { record, lines } = setup();
    record({ type: 'session.revoked', sessionId: 'sess2', userId: 'u4' });
    expect(lines()[0]).toMatchObject({
      level: INFO,
      audit: true,
      event: 'session.revoked',
      sessionId: 'sess2',
      userId: 'u4',
    });
  });

  it('logs session.rejected at warn for every reason', () => {
    const { record, lines } = setup();
    record({ type: 'session.rejected', reason: 'invalid_token' });
    record({ type: 'session.rejected', reason: 'revoked' });
    record({ type: 'session.rejected', reason: 'expired' });
    const reasons = lines().map((l) => [l.level, l.event, l['reason']]);
    expect(reasons).toEqual([
      [WARN, 'session.rejected', 'invalid_token'],
      [WARN, 'session.rejected', 'revoked'],
      [WARN, 'session.rejected', 'expired'],
    ]);
  });

  it('never leaks extra fields such as email, password, ip, cookie or token', () => {
    const { record, raw, lines } = setup();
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
    record(polluted);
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
  });

  it('throws on an unknown event type at runtime', () => {
    const { record } = setup();
    expect(() => {
      record({ type: 'bogus' } as unknown as AuditEvent);
    }).toThrow('Unknown audit event type');
  });
});
