import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import type { StaffPrincipal } from '../middleware/require-staff.js';
import type { TodayReportService } from '../reports/today-report.service.js';

export interface ReportsRouterDeps {
  report: TodayReportService;
  /** Builds the staff guard: any staff member when no permission is given. */
  guard: (permission?: string) => RequestHandler;
}

type GuardedRequest = Request & { staff: StaffPrincipal };

export function createReportsRouter(deps: ReportsRouterDeps): Router {
  const router = Router();

  router.get(
    '/api/v1/reports/today',
    deps.guard('reports.view'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { staff } = req as GuardedRequest;
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(await deps.report.today(staff.venueId));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
