import { Redis } from 'ioredis';
import { revokedSessions } from './auth/revoked-sessions.js';
import { parseEnv } from './config/env.js';
import { createLogger } from './logger.js';
import { createPool } from './db/pool.js';
import { createApp } from './app.js';

const env = parseEnv(process.env);
const logger = createLogger(env.LOG_LEVEL);
const pool = createPool(env);
const valkey = env.VALKEY_URL ? new Redis(env.VALKEY_URL, { maxRetriesPerRequest: 1 }) : undefined;
valkey?.on('error', (error) => {
  logger.error({ err: error }, 'valkey failed');
});
const app = createApp({
  env,
  logger,
  pool,
  ...(valkey ? { isSessionRevoked: revokedSessions(valkey) } : {}),
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'server listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    valkey?.disconnect();
    void pool.end().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
