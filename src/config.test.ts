import { describe, expect, it } from 'bun:test';
import { isDisposableAppDb, loadConfig, parseSqliteUrl, resolveSourceUrl } from './config';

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

describe('isDisposableAppDb', () => {
  it('accepts the per-worker databases the e2e harness creates', () => {
    expect(isDisposableAppDb('sqlite', 'sqlite:///:memory:')).toBe(true);
    expect(isDisposableAppDb('sqlite', 'sqlite:///e2e-worker-3.sqlite')).toBe(true);
    expect(
      isDisposableAppDb('postgres', 'postgresql://u:p@localhost:5433/waymark_app_e2e_worker_0')
    ).toBe(true);
  });

  it('rejects dev, shared and remote databases', () => {
    expect(isDisposableAppDb('sqlite', 'sqlite:///dev-waymark-app.sqlite')).toBe(false);
    expect(isDisposableAppDb('postgres', 'postgresql://u:p@localhost:5433/waymark_app')).toBe(
      false
    );
    expect(isDisposableAppDb('postgres', 'postgresql://u:p@localhost:5433/waymark_app_e2e')).toBe(
      false
    );
    expect(isDisposableAppDb('postgres', 'not a url')).toBe(false);
  });
});

describe('loadConfig', () => {
  const cleanEnv = {
    PORT: undefined,
    DEV_WAYMARK_SOURCE_URL: undefined,
    DEV_WAYMARK_SOURCE_DB_URL: undefined,
    DEV_WAYMARK_APP_DB_ADAPTER: undefined,
    DEV_WAYMARK_APP_DB_URL: undefined,
    DEV_WAYMARK_TEST_MODE: undefined,
  };

  it('rejects the old harmless-looking value instead of silently ignoring it', () => {
    withEnv(
      { ...cleanEnv, DEV_WAYMARK_TEST_MODE: '1', DEV_WAYMARK_APP_DB_URL: 'sqlite:///:memory:' },
      () => {
        expect(() => loadConfig()).toThrow(/must be unset or "dangerous-reset"/);
      }
    );
  });

  it('refuses test mode against the default dev SQLite file', () => {
    withEnv({ ...cleanEnv, DEV_WAYMARK_TEST_MODE: 'dangerous-reset' }, () => {
      expect(() => loadConfig()).toThrow(/Refusing to start/);
    });
  });

  it('refuses test mode against a non-worker postgres database, without echoing the URL', () => {
    withEnv(
      {
        ...cleanEnv,
        DEV_WAYMARK_TEST_MODE: 'dangerous-reset',
        DEV_WAYMARK_APP_DB_ADAPTER: 'postgres',
        DEV_WAYMARK_APP_DB_URL: 'postgresql://u:secret@db.example.com/waymark_app',
      },
      () => {
        expect(() => loadConfig()).toThrow(/Refusing to start/);
        expect(() => loadConfig()).not.toThrow(/secret/);
      }
    );
  });

  it('allows test mode against a disposable e2e database', () => {
    withEnv(
      {
        ...cleanEnv,
        DEV_WAYMARK_TEST_MODE: 'dangerous-reset',
        DEV_WAYMARK_APP_DB_URL: 'sqlite:///:memory:',
      },
      () => {
        expect(loadConfig().testMode).toBe(true);
      }
    );
  });

  it('returns defaults when no env vars are set', () => {
    withEnv(cleanEnv, () => {
      const config = loadConfig();
      expect(config.port).toBe(3000);
      expect(config.source.url).toBe('fixtures/golden/bucket');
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
    withEnv({ ...cleanEnv, DEV_WAYMARK_SOURCE_URL: 's3://bucket/waymark' }, () => {
      expect(loadConfig().source.url).toBe('s3://bucket/waymark');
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
        DEV_WAYMARK_SOURCE_URL: 'fixtures/e2e/bucket',
        DEV_WAYMARK_SOURCE_DB_URL: undefined,
        DEV_WAYMARK_APP_DB_URL: 'sqlite:///app.sqlite',
        DEV_WAYMARK_APP_DB_ADAPTER: 'sqlite',
        PORT: undefined,
      },
      () => {
        const config = loadConfig();
        expect(config.source.url).toBe('fixtures/e2e/bucket');
        expect(config.appDb.url).toBe('sqlite:///app.sqlite');
        expect(config.source.url).not.toBe(config.appDb.url);
      }
    );
  });
});

describe('resolveSourceUrl', () => {
  const noWarn = () => {};

  it('defaults to the golden fixture', () => {
    expect(resolveSourceUrl({}, noWarn)).toBe('fixtures/golden/bucket');
  });

  it('reads the pre-rename variable, with a warning', () => {
    const warnings: string[] = [];
    const url = resolveSourceUrl({ DEV_WAYMARK_SOURCE_DB_URL: 'az://c/w' }, m => warnings.push(m));
    expect(url).toBe('az://c/w');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('DEV_WAYMARK_SOURCE_URL');
  });

  it('prefers the new variable over the old one, without a warning', () => {
    const warnings: string[] = [];
    const env = { DEV_WAYMARK_SOURCE_URL: 'new', DEV_WAYMARK_SOURCE_DB_URL: 'old' };
    expect(resolveSourceUrl(env, m => warnings.push(m))).toBe('new');
    expect(warnings).toEqual([]);
  });

  it('rejects a database URL without echoing it', () => {
    const env = { DEV_WAYMARK_SOURCE_DB_URL: 'postgresql://user:secret@host/db' };
    expect(() => resolveSourceUrl(env, noWarn)).toThrow('not a postgresql database');
    expect(() => resolveSourceUrl(env, noWarn)).not.toThrow('secret');
    expect(() => resolveSourceUrl({ DEV_WAYMARK_SOURCE_URL: 'sqlite:///x' }, noWarn)).toThrow();
  });
});
