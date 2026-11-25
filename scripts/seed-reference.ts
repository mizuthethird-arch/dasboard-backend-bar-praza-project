import { parseEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { ensureDefaultVenue, seedFirstVenue } from '../src/db/seed/reference-data.js';

// Development and test only. Creates the default venue when it is missing and seeds its roles and
// permissions. Staff accounts are seeded by bp-identity since T041.
// Run after the migrations: docker compose exec -T api pnpm exec tsx scripts/seed-reference.ts

const env = parseEnv(process.env);
if (env.NODE_ENV === 'production') {
  throw new Error('The reference seed runs in development and test only');
}

const pool = createPool(env);
try {
  await ensureDefaultVenue(pool);
  const venueId = await seedFirstVenue(pool);
  process.stdout
    .write(`reference data seeded for venue ${venueId}; staff accounts come from bp-identity
`);
} finally {
  await pool.end();
}
