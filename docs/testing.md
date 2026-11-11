# Testing

Every backend command runs in Docker. The test suites need MySQL 8.4, which the compose
`test` profile starts for you.

## Run everything locally

```bash
pnpm test:db
```

This starts the `db-test` container (MySQL 8.4 on tmpfs, never published to the host) and
runs `pnpm test:ci` in the `test` container. The `TEST_DB_*` values in `.env` must be set;
see `.env.example`.

`db-test` stays up after the run. Stop it with `docker compose --profile test down`.

## What `test:ci` does

1. Runs every `test/**/*.test.ts` file with coverage. The gate is 98% for lines, functions,
   branches and statements.
2. Writes the vitest JSON report to `coverage/test-report.json`.
3. Runs `scripts/check-suites.ts`, which fails the run when:
   - a test file did not run (the count must match the files on disk),
   - a suite or test is skipped,
   - a test is marked todo,
   - a suite failed.
4. When `GITHUB_STEP_SUMMARY` is set (CI), it writes the coverage totals as a table.

Reports land in `coverage/`: `index.html` (browsable), `coverage-summary.json`, and the
text output in the log.

## CI

The `gate` job in `.github/workflows/ci.yml` runs `pnpm test:ci` against its MySQL service.
It uploads `coverage/` as the `coverage-report` artifact (14 days) whether the tests pass or
not.
