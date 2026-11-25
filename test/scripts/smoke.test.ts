import { describe, expect, it } from 'vitest';
import { runSmoke, type FetchLike } from '../../scripts/smoke.js';

// The smoke test passes when readiness, the health route and the CSRF route all answer, and
// names every route that does not. A network error counts as a failure, not a crash.

function healthyFetch(overrides: Record<string, () => Response> = {}): FetchLike {
  return (input) => {
    const path = new URL(input).pathname;
    const override = overrides[path];
    if (override) return Promise.resolve(override());
    if (path === '/api/v1/staff/auth/csrf') {
      return Promise.resolve(
        new Response('{}', {
          status: 200,
          headers: { 'set-cookie': 'bp_csrf=abc; Path=/; SameSite=Strict' },
        }),
      );
    }
    return Promise.resolve(new Response('{}', { status: 200 }));
  };
}

describe('runSmoke', () => {
  it('returns no failures when every route answers as expected', async () => {
    expect(await runSmoke('https://staging.example.com', healthyFetch())).toEqual([]);
  });

  it('names readiness when it answers 503', async () => {
    const failures = await runSmoke(
      'https://staging.example.com',
      healthyFetch({ '/readyz': () => new Response('', { status: 503 }) }),
    );
    expect(failures).toEqual(['readyz: unexpected status 503']);
  });

  it('names the health route and the CSRF route when they fail', async () => {
    const failures = await runSmoke(
      'https://staging.example.com',
      healthyFetch({
        '/api/health-check': () => new Response('', { status: 500 }),
        '/api/v1/staff/auth/csrf': () => new Response('{}', { status: 200 }),
      }),
    );
    expect(failures).toEqual([
      'health-check: unexpected status 500',
      'csrf: unexpected status 200',
    ]);
  });

  it('reports a network error as a failure for that route only', async () => {
    const fetchFn: FetchLike = (input) =>
      new URL(input).pathname === '/readyz'
        ? Promise.reject(new Error('connection refused'))
        : healthyFetch()(input);
    expect(await runSmoke('https://staging.example.com/', fetchFn)).toEqual(['readyz: no answer']);
  });

  it('requires the bp_csrf cookie on the CSRF route', async () => {
    const failures = await runSmoke(
      'https://staging.example.com',
      healthyFetch({
        '/api/v1/staff/auth/csrf': () =>
          new Response('{}', { status: 200, headers: { 'set-cookie': 'other=1' } }),
      }),
    );
    expect(failures).toEqual(['csrf: unexpected status 200']);
  });
});
