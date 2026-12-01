import { z } from 'zod';

const AppDbAdapterSchema = z.enum(['sqlite', 'postgres']);

const ConfigSchema = z.object({
  port: z.number(),
  // DESTRUCTIVE. Enables the e2e test harness: deletes every preset, visualization,
  // dashboard and waymark in the app-state DB at boot, and mounts the /test/* seeding
  // endpoints Playwright uses. Refused unless the app DB is disposable (see
  // isDisposableAppDb). Has no effect on the source.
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

/**
 * The only value of DEV_WAYMARK_TEST_MODE that turns test mode on. It names what test mode does,
 * so nobody sets it thinking it is a harmless flag.
 */
export const TEST_MODE_VALUE = 'dangerous-reset';

/**
 * Whether the app DB is one the e2e harness created for a single worker, and so safe for test
 * mode to wipe. These are exactly the shapes `urlForWorker` in test/strictTest.ts produces:
 *   sqlite   :memory:                 (fresh per process)
 *   sqlite   …-worker-N.sqlite        (per-worker file)
 *   postgres …/<name>_worker_N        (per-worker database)
 * Anything else, like the dev SQLite file or a shared, staging or production Postgres, is not.
 */
export function isDisposableAppDb(adapter: AppDbAdapter, url: string): boolean {
  if (adapter === 'sqlite') {
    const path = parseSqliteUrl(url);
    return path === ':memory:' || /-worker-\d+\.sqlite$/.test(path);
  }
  try {
    return /_worker_\d+$/.test(new URL(url).pathname.slice(1));
  } catch {
    return false;
  }
}

export function loadConfig(): Config {
  const port = parseInt(process.env.PORT ?? '3000', 10);

  const sourceUrl = resolveSourceUrl(process.env);

  // App state DB — default to local sqlite when not configured
  const rawAppAdapter = process.env.DEV_WAYMARK_APP_DB_ADAPTER ?? 'sqlite';
  const appUrl = process.env.DEV_WAYMARK_APP_DB_URL ?? 'sqlite:///dev-waymark-app.sqlite';

  const rawTestMode = process.env.DEV_WAYMARK_TEST_MODE;
  if (rawTestMode !== undefined && rawTestMode !== '' && rawTestMode !== TEST_MODE_VALUE) {
    // Fail rather than quietly run without test mode, so a stale `=1` is caught.
    throw new Error(
      `DEV_WAYMARK_TEST_MODE must be unset or "${TEST_MODE_VALUE}" (it wipes the app-state DB), ` +
        `not "${rawTestMode}".`
    );
  }
  const testMode = rawTestMode === TEST_MODE_VALUE;
  if (testMode && !isDisposableAppDb(AppDbAdapterSchema.parse(rawAppAdapter), appUrl)) {
    // Don't echo the URL: a Postgres URL can carry a password.
    throw new Error(
      `Refusing to start: DEV_WAYMARK_TEST_MODE=${TEST_MODE_VALUE} deletes all app-state data (presets, ` +
        'visualizations, dashboards, waymarks) at boot, and DEV_WAYMARK_APP_DB_URL is not a ' +
        'disposable e2e database (sqlite :memory:, *-worker-N.sqlite, or a postgres ' +
        '*_worker_N database). Unset DEV_WAYMARK_TEST_MODE, or run e2e through `bun test:e2e`.'
    );
  }

  return ConfigSchema.parse({
    port,
    testMode,
    source: { url: sourceUrl },
    appDb: { adapter: rawAppAdapter, url: appUrl },
  });
}
