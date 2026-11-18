import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Writable } from 'node:stream';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { createLogger } from '../../src/logger.js';
import { createPool, type DbPool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';

// Per-IP limits on the two unauthenticated routes that had none: refresh (every request
// counts, 60 per 15 minutes) and PIN unlock (failed answers only, 20 per 15 minutes).
// Both answer 429 RATE_LIMITED with Retry-After 900.

const env = parseEnv(process.env);
const silent = new Writable({
  write: (_c, _e, cb) => {
    cb();
  },
});
const logger = createLogger('silent', silent);
const ORIGIN = 'http://127.0.0.1:5283';
const CSRF = 'csrf-limit-test-value';
const REFRESH = '/api/v1/staff/auth/refresh';
const UNLOCK = '/api/v1/staff/auth/pin';
const DEVICE_COOKIE = '__Secure-bp_dev';
const FIFTEEN_MINUTES = '900';

let pool: DbPool;

beforeAll(async () => {
  pool = createPool(env);
  await runMigrations(pool);
});

afterAll(async () => {
  await pool.end();
});

function csrfPost(
  app: ReturnType<typeof createApp>,
  path: string,
  body: object = {},
): request.Test {
  return request(app)
    .post(path)
    .set('Origin', ORIGIN)
    .set('X-CSRF-Token', CSRF)
    .set('Cookie', `bp_csrf=${CSRF}`)
    .send(body);
}

function errorCode(body: unknown): string | undefined {
  return (body as { error?: { code?: string } }).error?.code;
}

describe('POST /api/v1/staff/auth/refresh per IP', () => {
  it('answers 429 with Retry-After on the 61st request from one IP in 15 minutes', async () => {
    const app = createApp({ env: { ...env, CORS_ORIGINS: [ORIGIN] }, logger, pool });
    for (let i = 0; i < 60; i += 1) {
      const res = await csrfPost(app, REFRESH);
      expect(res.status).not.toBe(429);
    }
    const limited = await csrfPost(app, REFRESH);
    expect(limited.status).toBe(429);
    expect(errorCode(limited.body)).toBe('rate_limited');
    expect(limited.headers['retry-after']).toBe(FIFTEEN_MINUTES);
  });
});

describe('POST /api/v1/staff/auth/pin per IP', () => {
  it('counts failed answers only: the 21st failure from one IP answers 429 with Retry-After', async () => {
    const app = createApp({ env: { ...env, CORS_ORIGINS: [ORIGIN] }, logger, pool });
    for (let i = 0; i < 20; i += 1) {
      const res = await csrfPost(app, UNLOCK, { pin: '0000' }).set(
        'Cookie',
        `bp_csrf=${CSRF}; ${DEVICE_COOKIE}=unknown-device-${String(i)}`,
      );
      expect(res.status).not.toBe(429);
    }
    const limited = await csrfPost(app, UNLOCK, { pin: '0000' }).set(
      'Cookie',
      `bp_csrf=${CSRF}; ${DEVICE_COOKIE}=unknown-device-last`,
    );
    expect(limited.status).toBe(429);
    expect(errorCode(limited.body)).toBe('rate_limited');
    expect(limited.headers['retry-after']).toBe(FIFTEEN_MINUTES);
  });
});
