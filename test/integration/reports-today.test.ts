import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { createPool, type DbPool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  createTodayReport,
  type TodayReportService,
} from '../../src/reports/today-report.service.js';
import { seedLoginFixtures, clearLoginFixtures, VENUE_ID } from '../helpers/login-fixtures.js';
import { clearOrders, insertOrder } from '../helpers/order-fixtures.js';

// The today report: counts by status, revenue without cancelled or demo orders, and the
// app's share, against a real MySQL with a fixed clock on Monday 2026-11-09.

const env = parseEnv(process.env);

let pool: DbPool;

beforeAll(async () => {
  pool = createPool(env);
  await runMigrations(pool);
  await seedLoginFixtures(pool);
});

beforeEach(async () => {
  await clearOrders(pool, [VENUE_ID]);
});

afterAll(async () => {
  await clearOrders(pool, [VENUE_ID]);
  await clearLoginFixtures(pool);
  await pool.end();
});

function report(): TodayReportService {
  return createTodayReport({ pool, now: () => new Date('2026-11-09T18:00:00+01:00') });
}

describe('GET /api/v1/reports/today data', () => {
  it('reports zeros and no average for a day with no orders', async () => {
    expect(await report().today(VENUE_ID)).toEqual({
      business_date: '2026-11-09',
      orders: { total: 0, new: 0, in_progress: 0, ready: 0, collected: 0, cancelled: 0 },
      revenue_cents: 0,
      app_sales_cents: 0,
      average_ticket_cents: null,
    });
  });

  it('counts each status and sums the billed orders', async () => {
    const day = { venueId: VENUE_ID, date: '2026-11-09', placedAt: '2026-11-09T13:00:00+01:00' };
    await insertOrder(pool, { ...day, number: '#1', totalCents: 1000, status: 'new' });
    await insertOrder(pool, { ...day, number: '#2', totalCents: 2000, status: 'preparing' });
    await insertOrder(pool, { ...day, number: '#3', totalCents: 3000, status: 'ready' });
    await insertOrder(pool, { ...day, number: '#4', totalCents: 4000, status: 'collected' });
    await insertOrder(pool, {
      ...day,
      number: '#5',
      totalCents: 9999,
      status: 'cancelled',
      channel: 'app',
    });

    const body = await report().today(VENUE_ID);
    expect(body.orders).toEqual({
      total: 5,
      new: 1,
      in_progress: 1,
      ready: 1,
      collected: 1,
      cancelled: 1,
    });
    expect(body.revenue_cents).toBe(10000);
    expect(body.average_ticket_cents).toBe(2500);
  });

  it('counts only the app channel for app sales', async () => {
    const day = { venueId: VENUE_ID, date: '2026-11-09', placedAt: '2026-11-09T13:00:00+01:00' };
    await insertOrder(pool, { ...day, number: '#1', totalCents: 1000, channel: 'app' });
    await insertOrder(pool, { ...day, number: '#2', totalCents: 500, channel: 'bar' });
    await insertOrder(pool, { ...day, number: '#3', totalCents: 250, channel: 'phone' });

    const body = await report().today(VENUE_ID);
    expect(body.app_sales_cents).toBe(1000);
    expect(body.revenue_cents).toBe(1750);
  });

  it('uses the wall clock when no clock is given', async () => {
    const live = createTodayReport({ pool });
    const body = await live.today(VENUE_ID);
    expect(body.orders.total).toBe(0);
    expect(body.business_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('leaves demo orders and other days out', async () => {
    await insertOrder(pool, {
      venueId: VENUE_ID,
      number: '#8',
      date: '2026-11-09',
      placedAt: '2026-11-09T13:00:00+01:00',
      totalCents: 5000,
      isDemo: true,
    });
    await insertOrder(pool, {
      venueId: VENUE_ID,
      number: '#9',
      date: '2026-11-08',
      placedAt: '2026-11-08T13:00:00+01:00',
      totalCents: 5000,
    });
    const body = await report().today(VENUE_ID);
    expect(body.orders.total).toBe(0);
    expect(body.revenue_cents).toBe(0);
  });
});
