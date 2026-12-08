import request from 'supertest';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { createPool, type DbPool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createLogger } from '../../src/logger.js';
import { accessTokenFor } from '../helpers/access-token.js';
import { clearLoginFixtures, seedLoginFixtures } from '../helpers/login-fixtures.js';

// The staff guard as the app wires it: real token verification and role permissions.

const env = parseEnv(process.env);
const silent = new Writable({
  write: (_c, _e, cb) => {
    cb();
  },
});

let pool: DbPool;

beforeAll(async () => {
  pool = createPool(env);
  await runMigrations(pool);
  await seedLoginFixtures(pool);
});

afterAll(async () => {
  await clearLoginFixtures(pool);
  await pool.end();
});

const report = (token: string): request.Test =>
  request(createApp({ env, logger: createLogger('silent', silent), pool }))
    .get('/api/v1/reports/today')
    .set('Cookie', `bp_s_at=${token}`);

describe('staff guard of the app', () => {
  it('lets a signed token with the permission of its role through', async () => {
    const res = await report(await accessTokenFor(pool, env, 'encargado@example.com'));
    expect(res.status).toBe(200);
  });

  it('refuses a token that does not verify', async () => {
    expect((await report('not-a-token')).status).toBe(401);
  });
});

describe('a revoked session on the app routes', () => {
  const get = (
    token: string,
    path: string,
    isSessionRevoked: () => Promise<boolean>,
  ): request.Test =>
    request(createApp({ env, logger: createLogger('silent', silent), pool, isSessionRevoked }))
      .get(path)
      .set('Cookie', `bp_s_at=${token}`);

  it('is refused', async () => {
    const path = '/api/v1/reports/today';
    const token = await accessTokenFor(pool, env, 'encargado@example.com');
    expect((await get(token, path, () => Promise.resolve(false))).status).toBe(200);
    const res = await get(token, path, () => Promise.resolve(true));
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error.code', 'session_expired');
  });

  it('answers 500 without details when the session list cannot be read', async () => {
    const token = await accessTokenFor(pool, env, 'encargado@example.com');
    const res = await get(token, '/api/v1/reports/today', () =>
      Promise.reject(new Error('valkey down')),
    );
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('valkey');
  });
});
