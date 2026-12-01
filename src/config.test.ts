import { describe, expect, it } from 'bun:test';
import { loadConfig, parseSqliteUrl } from './config';

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const originals: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    originals[k] = process.env[k];
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

describe('parseSqliteUrl', () => {
  it('strips sqlite:/// prefix', () => {
    expect(parseSqliteUrl('sqlite:///./data/file.sqlite')).toBe('./data/file.sqlite');
  });

  it('supports :memory: URL', () => {
    expect(parseSqliteUrl('sqlite:///:memory:')).toBe(':memory:');
  });

  it('passes plain paths through unchanged', () => {
    expect(parseSqliteUrl('dev-waymark.sqlite')).toBe('dev-waymark.sqlite');
    expect(parseSqliteUrl(':memory:')).toBe(':memory:');
  });
});

describe('loadConfig', () => {
  const cleanEnv = {
    PORT: undefined,
    DEV_WAYMARK_SOURCE_DB_ADAPTER: undefined,
    DEV_WAYMARK_SOURCE_DB_URL: undefined,
    DEV_WAYMARK_APP_DB_ADAPTER: undefined,
    DEV_WAYMARK_APP_DB_URL: undefined,
  };

  it('returns defaults when no env vars are set', () => {
    withEnv(cleanEnv, () => {
      const config = loadConfig();
      expect(config.port).toBe(3000);
      expect(config.sourceDb.url).toBe('fixtures/golden/bucket');
      expect(config.appDb.adapter).toBe('sqlite');
      expect(config.appDb.url).toBe('sqlite:///dev-waymark-app.sqlite');
    });
  });

  it('reads PORT', () => {
    withEnv({ ...cleanEnv, PORT: '4000' }, () => {
      expect(loadConfig().port).toBe(4000);
    });
  });

  it('reads the source URL', () => {
    withEnv({ ...cleanEnv, DEV_WAYMARK_SOURCE_DB_URL: 's3://bucket/waymark' }, () => {
      expect(loadConfig().sourceDb.url).toBe('s3://bucket/waymark');
    });
  });

  it('accepts the duckdb source adapter setting', () => {
    withEnv({ ...cleanEnv, DEV_WAYMARK_SOURCE_DB_ADAPTER: 'duckdb' }, () => {
      expect(loadConfig().sourceDb.url).toBe('fixtures/golden/bucket');
    });
  });

  it('rejects any other source adapter setting', () => {
    withEnv({ ...cleanEnv, DEV_WAYMARK_SOURCE_DB_ADAPTER: 'postgres' }, () => {
      expect(() => loadConfig()).toThrow('no longer supported');
    });
  });

  it('reads explicit app DB config', () => {
    withEnv(
      {
        ...cleanEnv,
        DEV_WAYMARK_APP_DB_ADAPTER: 'postgres',
        DEV_WAYMARK_APP_DB_URL: 'postgresql://user:pass@localhost:5432/app',
      },
      () => {
        const config = loadConfig();
        expect(config.appDb.adapter).toBe('postgres');
        expect(config.appDb.url).toBe('postgresql://user:pass@localhost:5432/app');
      }
    );
  });

  it('rejects unknown app adapter', () => {
    withEnv({ ...cleanEnv, DEV_WAYMARK_APP_DB_ADAPTER: 'mysql' }, () => {
      expect(() => loadConfig()).toThrow();
    });
  });
});

describe('source and app DB independence', () => {
  it('source URL and app URL are separate config values', () => {
    withEnv(
      {
        DEV_WAYMARK_SOURCE_DB_URL: 'fixtures/e2e/bucket',
        DEV_WAYMARK_APP_DB_URL: 'sqlite:///app.sqlite',
        DEV_WAYMARK_SOURCE_DB_ADAPTER: undefined,
        DEV_WAYMARK_APP_DB_ADAPTER: 'sqlite',
        PORT: undefined,
      },
      () => {
        const config = loadConfig();
        expect(config.sourceDb.url).toBe('fixtures/e2e/bucket');
        expect(config.appDb.url).toBe('sqlite:///app.sqlite');
        expect(config.sourceDb.url).not.toBe(config.appDb.url);
      }
    );
  });
});
