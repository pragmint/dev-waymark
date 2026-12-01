import { z } from 'zod';

const AppDbAdapterSchema = z.enum(['sqlite', 'postgres']);

const ConfigSchema = z.object({
  port: z.number(),
  // Enables the e2e test harness: truncates the app-state DB at boot and mounts
  // the /test/* seeding endpoints Playwright uses. Has no effect on the source.
  testMode: z.boolean(),
  // A pipeline snapshot, read through DuckDB (src/db/source/duckdb.ts).
  source: z.object({ url: z.string().min(1) }),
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

// The source used to be any of several databases, named by these settings.
const LEGACY_SOURCE_URL_VAR = 'DEV_WAYMARK_SOURCE_DB_URL';
const DATABASE_URL = /^(sqlite|postgres|postgresql|redshift|mysql):/i;

/**
 * The snapshot to read: `DEV_WAYMARK_SOURCE_URL`, else the pre-rename `DEV_WAYMARK_SOURCE_DB_URL`
 * (with a warning), else the golden fixture. Paths are relative to the working directory, so the
 * default only resolves from the repo root. A database URL left in an old .env fails here, with
 * a message, rather than as a DuckDB error at startup.
 */
export function resolveSourceUrl(
  env: Record<string, string | undefined>,
  warn: (message: string) => void = console.warn
): string {
  const legacy = env[LEGACY_SOURCE_URL_VAR];
  if (!env.DEV_WAYMARK_SOURCE_URL && legacy) {
    warn(`${LEGACY_SOURCE_URL_VAR} is deprecated; rename it to DEV_WAYMARK_SOURCE_URL.`);
  }
  const url = env.DEV_WAYMARK_SOURCE_URL || legacy || DEFAULT_SOURCE_URL;
  const scheme = DATABASE_URL.exec(url)?.[1];
  if (scheme) {
    // Name only the scheme: a database URL can carry a password.
    throw new Error(
      `The source must be a pipeline snapshot (a folder, s3:// or az:// URL), not a ${scheme} ` +
        'database: the source is always read through DuckDB. See .env.example.'
    );
  }
  return url;
}

export function loadConfig(): Config {
  const port = parseInt(process.env.PORT ?? '3000', 10);

  const sourceUrl = resolveSourceUrl(process.env);

  // App state DB — default to local sqlite when not configured
  const rawAppAdapter = process.env.DEV_WAYMARK_APP_DB_ADAPTER ?? 'sqlite';
  const appUrl = process.env.DEV_WAYMARK_APP_DB_URL ?? 'sqlite:///dev-waymark-app.sqlite';

  const testMode = process.env.DEV_WAYMARK_TEST_MODE === '1';

  return ConfigSchema.parse({
    port,
    testMode,
    source: { url: sourceUrl },
    appDb: { adapter: rawAppAdapter, url: appUrl },
  });
}
