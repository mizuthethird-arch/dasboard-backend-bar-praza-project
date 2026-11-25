import { describe, expect, it } from 'vitest';
import type { DbPool } from '../../src/db/pool.js';
import {
  ensureDefaultVenue,
  FIRST_VENUE_ID,
  seedFirstVenue,
} from '../../src/db/seed/reference-data.js';

describe('seedFirstVenue', () => {
  it('refuses to seed roles when no venue exists yet', async () => {
    const pool = { query: () => Promise.resolve([[], []]) } as unknown as DbPool;
    await expect(seedFirstVenue(pool)).rejects.toThrow('No venue exists yet');
  });
});

describe('seedFirstVenue with a venue', () => {
  it('seeds the first venue and returns its id', async () => {
    const executed: string[] = [];
    const pool = {
      query: () => Promise.resolve([[{ id: 'venue-1' }], []]),
      execute: (sql: string) => {
        executed.push(sql);
        return Promise.resolve([[], []]);
      },
    } as unknown as DbPool;
    await expect(seedFirstVenue(pool)).resolves.toBe('venue-1');
    expect(executed.some((sql) => sql.includes('INSERT IGNORE INTO identity_permissions'))).toBe(
      true,
    );
  });
});

describe('ensureDefaultVenue', () => {
  it('inserts the Bar Praza venue once and returns its id', async () => {
    const executed: unknown[][] = [];
    const pool = {
      execute: (sql: string, values: unknown[]) => {
        executed.push([sql, ...values]);
        return Promise.resolve([[], []]);
      },
    } as unknown as DbPool;
    await expect(ensureDefaultVenue(pool)).resolves.toBe(FIRST_VENUE_ID);
    expect(executed[0]).toEqual([
      'INSERT IGNORE INTO venue_venues (id, name) VALUES (?, ?)',
      FIRST_VENUE_ID,
      'Bar Praza',
    ]);
  });
});
