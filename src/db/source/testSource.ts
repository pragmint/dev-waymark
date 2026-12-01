import { DuckDBInstance } from '@duckdb/node-api';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DuckdbSourceAdapter } from './duckdb';

// A source for tests: the given entities and values as a folder of Parquet files, read through
// the DuckDB adapter as any source is. Closing the adapter deletes the folder.

export type TestEntity = { id: number; name: string; type: string; created_at?: string };
export type TestMetadata = {
  entity_id: number;
  key: string;
  value: string | null;
  value_type: string;
  created_at?: string;
  updated_at?: string;
};
export type TestRows = { entities: TestEntity[]; metadata: TestMetadata[] };

const CREATED_AT = '2026-01-01T00:00:00Z';

const TABLES = {
  entities: { id: 'BIGINT', name: 'VARCHAR', type: 'VARCHAR', created_at: 'VARCHAR' },
  entity_metadata: {
    id: 'BIGINT',
    entity_id: 'BIGINT',
    key: 'VARCHAR',
    value: 'VARCHAR',
    value_type: 'VARCHAR',
    created_at: 'VARCHAR',
    updated_at: 'VARCHAR',
  },
};

function tableRows({ entities, metadata }: TestRows): Record<keyof typeof TABLES, object[]> {
  return {
    entities: entities.map(e => ({ ...e, created_at: e.created_at || CREATED_AT })),
    entity_metadata: metadata.map((m, index) => ({
      id: index + 1,
      ...m,
      created_at: m.created_at || CREATED_AT,
      updated_at: m.updated_at || CREATED_AT,
    })),
  };
}

export async function createTestSource(rows: TestRows): Promise<DuckdbSourceAdapter> {
  const dir = mkdtempSync(join(tmpdir(), 'waymark-test-source-'));
  const instance = await DuckDBInstance.create(':memory:');
  const connection = await instance.connect();
  try {
    for (const [table, data] of Object.entries(tableRows(rows))) {
      const columns = TABLES[table as keyof typeof TABLES];
      const spec = Object.entries(columns).map(([name, type]) => `"${name}" ${type}`);
      await connection.run(`CREATE TABLE "${table}" (${spec.join(', ')})`);
      if (data.length > 0) {
        const input = join(dir, `${table}.ndjson`);
        writeFileSync(input, data.map(row => JSON.stringify(row)).join('\n'));
        const types = Object.entries(columns).map(([name, type]) => `'${name}': '${type}'`);
        await connection.run(
          `INSERT INTO "${table}" SELECT * FROM read_json('${input}',
             format = 'newline_delimited', columns = {${types.join(', ')}})`
        );
        rmSync(input);
      }
      await connection.run(
        `COPY "${table}" TO '${join(dir, `${table}.parquet`)}' (FORMAT parquet)`
      );
    }
  } finally {
    connection.closeSync();
    instance.closeSync();
  }
  const adapter = await DuckdbSourceAdapter.create(dir);
  const close = adapter.close.bind(adapter);
  adapter.close = async () => {
    await close();
    rmSync(dir, { recursive: true, force: true });
  };
  return adapter;
}
