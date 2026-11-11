import { describe, expect, it } from 'vitest';
import { checkSuites, coverageMarkdown, type SuiteReport } from '../../scripts/check-suites.js';

// The suite gate reads the vitest JSON report: every test file must run, and nothing may be
// skipped, marked todo or failed. The coverage summary becomes a markdown table for CI.

function files(count: number): SuiteReport['testResults'] {
  return Array.from({ length: count }, (_, index) => ({
    name: `test/file-${String(index)}.test.ts`,
  }));
}

function report(overrides: Partial<SuiteReport> = {}): SuiteReport {
  return {
    testResults: files(59),
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    ...overrides,
  };
}

describe('checkSuites', () => {
  it('passes when every test file ran and nothing is skipped', () => {
    expect(checkSuites(report(), 59)).toEqual({ ok: true, problems: [] });
  });

  it('fails when a suite is skipped', () => {
    const result = checkSuites(report({ numPendingTestSuites: 1 }), 59);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['1 test suite skipped']);
  });

  it('fails when tests are skipped', () => {
    const result = checkSuites(report({ numPendingTests: 2 }), 59);
    expect(result.problems).toEqual(['2 tests skipped']);
  });

  it('fails when tests are marked todo', () => {
    const result = checkSuites(report({ numTodoTests: 1 }), 59);
    expect(result.problems).toEqual(['1 test marked todo']);
  });

  it('fails when a suite failed', () => {
    const result = checkSuites(report({ numFailedTestSuites: 1 }), 59);
    expect(result.problems).toEqual(['1 test suite failed']);
  });

  it('fails when fewer test files ran than exist on disk', () => {
    const result = checkSuites(report({ testResults: files(58) }), 59);
    expect(result.problems).toEqual(['expected 59 test files, ran 58']);
  });

  it('reports every problem at once', () => {
    const result = checkSuites(
      report({ numPendingTestSuites: 1, numPendingTests: 3, testResults: files(57) }),
      59,
    );
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(3);
  });
});

describe('coverageMarkdown', () => {
  it('writes the four coverage metrics as a table', () => {
    const markdown = coverageMarkdown({
      total: {
        lines: { pct: 99.1 },
        statements: { pct: 98.8 },
        functions: { pct: 98.5 },
        branches: { pct: 98.2 },
      },
    });
    expect(markdown).toBe(
      [
        '| Metric | Coverage |',
        '| --- | --- |',
        '| Lines | 99.1% |',
        '| Statements | 98.8% |',
        '| Functions | 98.5% |',
        '| Branches | 98.2% |',
        '',
      ].join('\n'),
    );
  });
});
