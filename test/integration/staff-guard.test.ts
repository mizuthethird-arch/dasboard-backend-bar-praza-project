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

const orders = (token: string): request.Test =>
  request(createApp({ env, logger: createLogger('silent', silent), pool }))
    .get('/api/v1/orders')
    .set('Cookie', `bp_s_at=${token}`);

describe('staff guard of the app', () => {
  it('lets a signed token with the permission of its role through', async () => {
    const res = await orders(await accessTokenFor(pool, env, 'encargado@example.com'));
    expect(res.status).toBe(200);
  });

  it('refuses a token that does not verify', async () => {
    expect((await orders('not-a-token')).status).toBe(401);
  });
});
