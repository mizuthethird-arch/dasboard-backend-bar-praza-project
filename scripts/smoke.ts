import { pathToFileURL } from 'node:url';

// Post-deploy smoke test. Run after the new container takes traffic: it checks that the
// process answers readiness, the health route and the CSRF cookie route. Exits 1 on any failure.
// Usage: SMOKE_BASE_URL=https://staging.example.com pnpm exec tsx scripts/smoke.ts

const TIMEOUT_MS = 5000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Runs every check and returns one line per failure. An empty list means the deploy is healthy. */
export async function runSmoke(baseUrl: string, fetchFn: FetchLike = fetch): Promise<string[]> {
  const failures: string[] = [];
  const base = baseUrl.replace(/\/+$/, '');

  const probe = async (
    name: string,
    path: string,
    ok: (res: Response) => boolean,
  ): Promise<void> => {
    try {
      const res = await fetchFn(`${base}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!ok(res)) failures.push(`${name}: unexpected status ${String(res.status)}`);
    } catch {
      failures.push(`${name}: no answer`);
    }
  };

  await probe('readyz', '/readyz', (res) => res.status === 200);
  await probe('health-check', '/api/health-check', (res) => res.status === 200);
  await probe('csrf', '/api/v1/staff/auth/csrf', (res) => {
    const cookies = res.headers.getSetCookie();
    return res.status === 200 && cookies.some((line) => line.startsWith('bp_csrf='));
  });

  return failures;
}

async function main(): Promise<number> {
  const baseUrl = process.env['SMOKE_BASE_URL'];
  if (baseUrl === undefined || baseUrl === '') {
    process.stderr.write('SMOKE_BASE_URL is not set\n');
    return 1;
  }
  const failures = await runSmoke(baseUrl);
  if (failures.length === 0) {
    process.stdout.write(`smoke ok: ${baseUrl}\n`);
    return 0;
  }
  for (const failure of failures) {
    process.stderr.write(`smoke failed: ${failure}\n`);
  }
  return 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
