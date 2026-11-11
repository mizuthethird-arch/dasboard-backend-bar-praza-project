import type { RowDataPacket } from 'mysql2';
import type { DbPool } from '../db/pool.js';
import { madridClock } from '../venue/business-clock.js';

export interface TodayReport {
  business_date: string;
  orders: {
    total: number;
    new: number;
    in_progress: number;
    ready: number;
    collected: number;
    cancelled: number;
  };
  /** Billed orders only: cancelled and demo orders are left out. */
  revenue_cents: number;
  app_sales_cents: number;
  average_ticket_cents: number | null;
}

export interface TodayReportService {
  today(venueId: string): Promise<TodayReport>;
}

export interface TodayReportDeps {
  pool: DbPool;
  now?: () => Date;
}

interface TotalsRow extends RowDataPacket {
  total: number;
  new_count: number | string;
  in_progress: number | string;
  ready_count: number | string;
  collected: number | string;
  cancelled: number | string;
  revenue: number | string;
  app_sales: number | string;
  billed: number | string;
}

/** The business day's counts and sales, in Madrid time. Demo orders are not counted. */
export function createTodayReport(deps: TodayReportDeps): TodayReportService {
  const { pool } = deps;
  const now = deps.now ?? ((): Date => new Date());

  return {
    async today(venueId) {
      const date = madridClock(now()).date;
      const [rows] = await pool.query<TotalsRow[]>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(status = 'new'), 0) AS new_count,
                COALESCE(SUM(status = 'preparing'), 0) AS in_progress,
                COALESCE(SUM(status = 'ready'), 0) AS ready_count,
                COALESCE(SUM(status = 'collected'), 0) AS collected,
                COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_cents END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN status <> 'cancelled' AND channel = 'app' THEN total_cents END), 0) AS app_sales,
                COUNT(CASE WHEN status <> 'cancelled' THEN 1 END) AS billed
           FROM ordering_orders
          WHERE venue_id = ? AND business_date = ? AND is_demo = 0`,
        [venueId, date],
      );
      // An aggregate without GROUP BY always returns exactly one row.
      const row = rows[0] as TotalsRow;
      const billed = Number(row.billed);
      const revenue = Number(row.revenue);
      return {
        business_date: date,
        orders: {
          total: row.total,
          new: Number(row.new_count),
          in_progress: Number(row.in_progress),
          ready: Number(row.ready_count),
          collected: Number(row.collected),
          cancelled: Number(row.cancelled),
        },
        revenue_cents: revenue,
        app_sales_cents: Number(row.app_sales),
        average_ticket_cents: billed === 0 ? null : Math.round(revenue / billed),
      };
    },
  };
}
