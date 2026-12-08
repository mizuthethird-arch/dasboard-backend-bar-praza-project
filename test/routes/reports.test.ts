import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createReportsRouter } from '../../src/routes/reports.js';
import { errorHandler } from '../../src/middleware/error-handler.js';

// The today report route with a scripted service: the permission it asks for and a service
// failure reaching the error handler.

const TODAY_BODY = {
  business_date: '2026-11-09',
  orders: { total: 0, new: 0, in_progress: 0, ready: 0, collected: 0, cancelled: 0 },
  revenue_cents: 0,
  app_sales_cents: 0,
  average_ticket_cents: null,
};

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
  app.use(createReportsRouter({ report: { today }, guard }), errorHandler);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  today.mockResolvedValue(TODAY_BODY);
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
