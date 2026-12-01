import { z } from 'zod';

const AppDbAdapterSchema = z.enum(['sqlite', 'postgres']);

const ConfigSchema = z.object({
  port: z.number(),
  // Enables the e2e test harness: truncates the app-state DB at boot and mounts
  // the /test/* seeding endpoints Playwright uses. Has no effect on the source DB.
  testMode: z.boolean(),
  // A pipeline snapshot, read through DuckDB (src/db/source/duckdb.ts).
  sourceDb: z.object({ url: z.string().min(1) }),
  appDb: z.object({
    adapter: AppDbAdapterSchema,
    url: z.string().min(1),
  }),
});

export type Config = z.infer<typeof ConfigSchema>;

/** The golden fixture: what `bun dev` reads when no source is configured. */
export const DEFAULT_SOURCE_URL = 'fixtures/golden/bucket';
export type AppDbAdapter = z.infer<typeof AppDbAdapterSchema>;

/**
 * Parse a sqlite:// URL to the path that Bun's SQLite driver expects.
 *   sqlite:///path/to/file.sqlite → path/to/file.sqlite
 *   sqlite:///:memory:            → :memory:
 *   plain path                    → unchanged
 */
export function parseSqliteUrl(url: string): string {
  if (url.startsWith('sqlite:///')) return url.slice('sqlite:///'.length);
  return url;
}

export function loadConfig(): Config {
  const port = parseInt(process.env.PORT ?? '3000', 10);

  // Source DB — default to the golden fixture (fixtures/golden/bucket/), a pipeline snapshot
  // read through DuckDB, when no source is configured. Paths are relative to the working
  // directory, so the default only resolves from the repo root.
  const sourceUrl = process.env.DEV_WAYMARK_SOURCE_DB_URL ?? DEFAULT_SOURCE_URL;
  // The source used to be any of several databases; fail clearly on an old .env naming one.
  const legacyAdapter = process.env.DEV_WAYMARK_SOURCE_DB_ADAPTER;
  if (legacyAdapter && legacyAdapter !== 'duckdb') {
    throw new Error(
      `DEV_WAYMARK_SOURCE_DB_ADAPTER=${legacyAdapter} is no longer supported: the source is ` +
        'always a pipeline snapshot read through DuckDB. Remove the setting and point ' +
        'DEV_WAYMARK_SOURCE_DB_URL at the snapshot.'
    );
  }

  // App state DB — default to local sqlite when not configured
  const rawAppAdapter = process.env.DEV_WAYMARK_APP_DB_ADAPTER ?? 'sqlite';
  const appUrl = process.env.DEV_WAYMARK_APP_DB_URL ?? 'sqlite:///dev-waymark-app.sqlite';

  const testMode = process.env.DEV_WAYMARK_TEST_MODE === '1';

  return ConfigSchema.parse({
    port,
    testMode,
    sourceDb: { url: sourceUrl },
    appDb: { adapter: rawAppAdapter, url: appUrl },
  });
}
