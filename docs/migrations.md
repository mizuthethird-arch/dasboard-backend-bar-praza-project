# Migrations

Schema changes live in `src/db/migrations/` as numbered SQL files. Each file has a reversal in
`src/db/migrations/down/`, with the same name and a `.down.sql` suffix.

## Commands

```bash
pnpm migrate status      # every file: applied, pending or changed
pnpm migrate up          # apply the pending files, oldest first
pnpm migrate down <n>    # revert the newest n applied files, newest first
```

`pnpm migrate` runs `dist/db/migrate-cli.js`, so run `pnpm build` first. In the dev container it
runs against the database in `.env`. `down` needs an explicit count: there is no default.

## Rules

- **Every migration has a down script.** The test `test/db/migration-files.test.ts` fails the
  gate when one is missing, and when a down script has no migration.
- **Applied files are immutable.** The runner stores a SHA-256 of each file when it applies it.
  If an applied file changes, `up` refuses to run and names the file. Fix it with a new migration.
- **Up then down then up leaves the same schema.** `test/integration/migrations-roundtrip.test.ts`
  checks this against MySQL on every gate run.
- **Expand, migrate data, contract.** A change that renames or removes something is three
  reversible migrations: add the new shape, move the data with a separate migration, then drop
  the old shape. Each step can be reverted on its own.
- **Down scripts drop only what their up created.** A down script that would discard data should
  fail instead. `0003_device_tokens.down.sql` is the example: it refuses while devices use the
  four kinds that the migration added.
- **DDL is not transactional.** A failed statement leaves the earlier ones applied. The ledger row
  for the failed file is not written, so fix the cause and run `up` again.
- **Reviewed before it runs outside tests.** The DBA reviewer named in `agents-brain/project.md`
  reviews every migration and its down script first.

## Deploys

The deploy job runs `pnpm migrate up` before the new version takes traffic (task T015). Until that
job exists, migrations run by hand.
