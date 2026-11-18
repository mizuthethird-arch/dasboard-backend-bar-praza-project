import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The CI job that runs the frontend's real-API specs starts the stack with `docker compose up
// --wait`. --wait only returns once every service with a healthcheck is healthy, so the api
// service must have one, and it must check the health route that answers only when MySQL does.

const COMPOSE = join(import.meta.dirname, '..', '..', 'compose.yaml');

/** The lines of one top-level service, from its key to the next service or top-level key. */
function serviceBlock(compose: string, name: string): string[] {
  const lines = compose.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  if (start === -1) return [];
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(line) || /^\S/.test(line)) break;
    block.push(line);
  }
  return block;
}

describe('compose.yaml api service', () => {
  const compose = readFileSync(COMPOSE, 'utf8');
  const api = serviceBlock(compose, 'api').join('\n');

  it('declares a healthcheck, so docker compose up --wait can wait for the api', () => {
    expect(api).toMatch(/^ {4}healthcheck:$/m);
  });

  it('checks /api/health-check, which answers only when the database answers', () => {
    expect(api).toContain('/api/health-check');
    expect(api).toMatch(/process\.exit\(r\.ok \? 0 : 1\)/);
  });
});
