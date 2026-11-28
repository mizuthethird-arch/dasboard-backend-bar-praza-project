import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createAuditLogger, type AuditEvent } from '../../src/audit/audit-logger.js';
import { createLogger } from '../../src/logger.js';
import type { Db } from '../../src/db/transaction.js';

interface Insert {
  sql: string;
  values: unknown[];
}

interface Setup {
  record: (event: AuditEvent) => Promise<void>;
  inserts: Insert[];
  lines: () => Record<string, unknown>[];
}

function setup(fail = false): Setup {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  const audit = createAuditLogger(createLogger('debug', stream));
  const inserts: Insert[] = [];
  const db = {
    execute: (sql: string, values: unknown[]) => {
      if (fail) return Promise.reject(new Error('insert failed'));
      inserts.push({ sql, values });
      return Promise.resolve([{}, []]);
    },
  } as unknown as Db;
  return {
    record: (event: AuditEvent) => audit.record(event, db),
    inserts,
    lines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('createAuditLogger', () => {
  it('writes a venue pause with its venue, actor and duration, then logs it', async () => {
    const { record, inserts, lines } = setup();
    await record({ type: 'venue.pause', venueId: 'v1', staffId: 's7', duration: 'rest_of_day' });
    expect(inserts[0]?.sql).toContain('INSERT INTO ops_audit_log');
    expect(inserts[0]?.values.slice(1)).toEqual([
      'v1',
      's7',
      'venue.pause',
      'v1',
      '{"staffId":"s7","duration":"rest_of_day"}',
      null,
      null,
    ]);
    expect(lines()[0]).toMatchObject({
      audit: true,
      event: 'venue.pause',
      staffId: 's7',
      duration: 'rest_of_day',
    });
  });

  it('writes a venue resume', async () => {
    const { record, inserts } = setup();
    await record({ type: 'venue.resume', venueId: 'v1', staffId: 's7' });
    expect(inserts[0]?.values[5]).toBe('{"staffId":"s7"}');
  });

  it('never logs a field outside the allow list', async () => {
    const { record, lines } = setup();
    await record({
      type: 'venue.resume',
      venueId: 'v1',
      staffId: 's7',
      email: 'leak@example.com',
    } as AuditEvent);
    expect(JSON.stringify(lines())).not.toContain('leak@example.com');
  });

  it('propagates a failed insert and logs nothing', async () => {
    const { record, lines } = setup(true);
    await expect(record({ type: 'venue.resume', venueId: 'v1', staffId: 's7' })).rejects.toThrow(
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
