import type { Config, SourceDbSeed } from '../../config';
import { parseSqliteUrl } from '../../config';
import type { SourceDataAdapter } from './adapter';
import { SqliteSourceAdapter } from './sqlite';
import { PostgresSourceAdapter } from './postgres';
import { RedshiftSourceAdapter } from './redshift';
import { DuckdbSourceAdapter } from './duckdb';
import { seedE2EData } from './e2eSeed';
import { POSTGRES_SOURCE_SCHEMA_DDL } from './schema';
import { confirmDestructiveSeed, maskConnectionTarget } from './confirmDestructive';

async function seedInto(adapter: SourceDataAdapter, seed: SourceDbSeed): Promise<void> {
  if (seed === 'e2e') return seedE2EData(adapter);
}

export async function createSourceAdapter(
  config: Config['sourceDb'],
  testMode = false
): Promise<SourceDataAdapter> {
  switch (config.adapter) {
    case 'sqlite': {
      const path = parseSqliteUrl(config.url);
      // Apply the source schema for :memory: (empty by definition) and whenever
      // we're about to seed. File-based configured DBs are assumed to have the
      // schema already unless seeding is requested.
      const applySchema = path === ':memory:' || config.seed !== 'none';
      const adapter = new SqliteSourceAdapter(path, applySchema);
      if (config.seed !== 'none') {
        if (path !== ':memory:' && !testMode) {
          await confirmDestructiveSeed(`sqlite source database at ${path}`);
        }
        const t0 = performance.now();
        console.error(`[dev-waymark] Seeding source DB (adapter=sqlite, seed=${config.seed})…`);
        await adapter.execute('DELETE FROM entity_metadata');
        await adapter.execute('DELETE FROM entities');
        await seedInto(adapter, config.seed);
        const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
        console.error(`[dev-waymark] Seed complete in ${elapsed}s`);
      }
      return adapter;
    }
    case 'postgres': {
      const adapter = new PostgresSourceAdapter(config.url);
      if (config.seed !== 'none') {
        if (!testMode) {
          await confirmDestructiveSeed(
            `postgres source database at ${maskConnectionTarget(config.url)}`
          );
        }
        const t0 = performance.now();
        console.error(`[dev-waymark] Seeding source DB (adapter=postgres, seed=${config.seed})…`);
        await adapter.execute(POSTGRES_SOURCE_SCHEMA_DDL);
        await adapter.execute('TRUNCATE entities, entity_metadata RESTART IDENTITY CASCADE');
        await seedInto(adapter, config.seed);
        const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
        console.error(`[dev-waymark] Seed complete in ${elapsed}s`);
      }
      return adapter;
    }
    case 'redshift': {
      if (config.seed !== 'none') {
        throw new Error(
          `Redshift source does not support seeding (DEV_WAYMARK_SOURCE_DB_SEED='${config.seed}')`
        );
      }
      return new RedshiftSourceAdapter(config.url);
    }
    case 'duckdb': {
      if (config.seed !== 'none') {
        throw new Error(
          `DuckDB source does not support seeding (DEV_WAYMARK_SOURCE_DB_SEED='${config.seed}')`
        );
      }
      return DuckdbSourceAdapter.create(config.url);
    }
    default: {
      const _exhaustive: never = config.adapter;
      throw new Error(`Unknown source adapter: ${_exhaustive}`);
    }
  }
}
