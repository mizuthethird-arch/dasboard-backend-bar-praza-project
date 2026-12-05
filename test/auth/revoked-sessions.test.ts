import { describe, expect, it } from 'vitest';
import { revokedSessions } from '../../src/auth/revoked-sessions.js';

describe('revokedSessions', () => {
  const keys = new Set(['revoked:sid:gone']);
  const isRevoked = revokedSessions({ exists: (key) => Promise.resolve(keys.has(key) ? 1 : 0) });

  it('is true only for a session identity listed', async () => {
    expect(await isRevoked('gone')).toBe(true);
    expect(await isRevoked('live')).toBe(false);
  });

  it('rejects when the store fails, so the request is refused', async () => {
    const broken = revokedSessions({ exists: () => Promise.reject(new Error('down')) });
    await expect(broken('live')).rejects.toThrow('down');
  });
});
