import type { Config } from '../../config';
import { parseSqliteUrl } from '../../config';
import type { SourceDataAdapter } from './adapter';
import { SqliteSourceAdapter } from './sqlite';
import { PostgresSourceAdapter } from './postgres';
import { RedshiftSourceAdapter } from './redshift';
import { DuckdbSourceAdapter } from './duckdb';

export async function createSourceAdapter(config: Config['sourceDb']): Promise<SourceDataAdapter> {
  switch (config.adapter) {
    case 'sqlite': {
      const path = parseSqliteUrl(config.url);
      // An in-memory source is empty by definition, so give it the schema; a file is assumed
      // to have it already.
      return new SqliteSourceAdapter(path, path === ':memory:');
    }
    case 'postgres':
      return new PostgresSourceAdapter(config.url);
    case 'redshift':
      return new RedshiftSourceAdapter(config.url);
    case 'duckdb':
      return DuckdbSourceAdapter.create(config.url);
    default: {
      const _exhaustive: never = config.adapter;
      throw new Error(`Unknown source adapter: ${_exhaustive}`);
    }
  }
}
