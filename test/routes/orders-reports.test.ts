import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createOrdersRouter } from '../../src/routes/orders.js';
import { createReportsRouter } from '../../src/routes/reports.js';
import { errorHandler } from '../../src/middleware/error-handler.js';

// The order list and today report routes with scripted services: query validation, the
// permission each route asks for, and a service failure reaching the error handler.

const LIST_BODY = { data: [] };
const TODAY_BODY = {
  business_date: '2026-11-09',
  orders: { total: 0, new: 0, in_progress: 0, ready: 0, collected: 0, cancelled: 0 },
  revenue_cents: 0,
  app_sales_cents: 0,
  average_ticket_cents: null,
};

const list = vi.fn();
const today = vi.fn();
const guard = vi.fn((_permission?: string) => {
  const handler: RequestHandler = (req, _res, next) => {
    (req as unknown as { staff: unknown }).staff = { venueId: 'v1', staffId: 's1' };
    next();
  };
  return handler;
});

function makeApp(): express.Express {
  const app = express();
  app.use(
    createOrdersRouter({ service: { list }, guard }),
    createReportsRouter({ report: { today }, guard }),
    errorHandler,
  );
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue(LIST_BODY);
  today.mockResolvedValue(TODAY_BODY);
});

describe('GET /api/v1/orders', () => {
  it('asks for orders.view and lists with the defaults', async () => {
    const res = await request(makeApp()).get('/api/v1/orders');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(LIST_BODY);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(guard).toHaveBeenCalledWith('orders.view');
    expect(list).toHaveBeenCalledWith('v1', { period: 'today', limit: 50 });
  });

  it('passes the filters and the search through', async () => {
    await request(makeApp()).get(
      '/api/v1/orders?period=last_7_days&channel=app&status=ready&q=Ana&limit=10',
    );
    expect(list).toHaveBeenCalledWith('v1', {
      period: 'last_7_days',
      channel: 'app',
      status: 'ready',
      q: 'Ana',
      limit: 10,
    });
  });

  it('treats an empty search as no search', async () => {
    await request(makeApp()).get('/api/v1/orders?q=');
    expect(list).toHaveBeenCalledWith('v1', { period: 'today', limit: 50 });
  });

  it('answers 400 for an unknown period, channel, status or a limit out of range', async () => {
    const app = makeApp();
    for (const query of [
      'period=month',
      'channel=glovo',
      'status=lost',
      'limit=0',
      'limit=101',
      'limit=abc',
    ]) {
      const res = await request(app).get(`/api/v1/orders?${query}`);
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('answers 500 without details when the service fails', async () => {
    list.mockRejectedValueOnce(new Error('database is down'));
    const res = await request(makeApp()).get('/api/v1/orders');
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('database is down');
  });
});

describe('GET /api/v1/reports/today', () => {
  it('asks for reports.view and returns the report', async () => {
    const res = await request(makeApp()).get('/api/v1/reports/today');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(TODAY_BODY);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(guard).toHaveBeenCalledWith('reports.view');
    expect(today).toHaveBeenCalledWith('v1');
  });

  it('answers 500 without details when the service fails', async () => {
    today.mockRejectedValueOnce(new Error('database is down'));
    const res = await request(makeApp()).get('/api/v1/reports/today');
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('database is down');
  });
});
