/**
 * Generates synthetic entities + metadata at load-test volumes, as a folder of Parquet files
 * the DuckDB source reads like any snapshot (no lineage).
 *
 * Usage: bun scripts/genLoadTestData.ts [out-dir]   (default ./big-test-source)
 * Then:  DEV_WAYMARK_SOURCE_DB_URL=./big-test-source bun dev
 */

import { DuckDBInstance } from '@duckdb/node-api';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const N_ENTITIES = 100000;
const N_KEYS = 200;
const TYPES = ['jira_ticket', 'github_pr', 'incident'];

// Fields cycle string/number/date — enough variety to exercise every
// filter/aggregation code path without per-key special-casing.
const FIELD_TYPES = ['string', 'number', 'date'];

const outDir = resolve(process.argv[2] ?? './big-test-source');
mkdirSync(outDir, { recursive: true });

const instance = await DuckDBInstance.create(':memory:');
const connection = await instance.connect();
const types = `[${TYPES.map(t => `'${t}'`).join(', ')}]`;
const fieldTypes = `[${FIELD_TYPES.map(t => `'${t}'`).join(', ')}]`;
const now = "strftime(now() AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%SZ')";

console.log(`Generating ${N_ENTITIES} entities x ${N_KEYS} metadata keys into ${outDir}`);
const t0 = performance.now();

await connection.run(`
  COPY (
    SELECT i AS id, 'TH-' || lpad(i::VARCHAR, 6, '0') AS name,
           ${types}[i % ${TYPES.length} + 1] AS type, ${now} AS created_at
    FROM range(1, ${N_ENTITIES + 1}) t(i)
  ) TO '${join(outDir, 'entities.parquet')}' (FORMAT parquet)`);

await connection.run(`
  COPY (
    WITH keys AS (
      SELECT k, ${fieldTypes}[k % ${FIELD_TYPES.length} + 1] AS value_type
      FROM range(0, ${N_KEYS}) t(k)
    )
    SELECT row_number() OVER () AS id, e AS entity_id, value_type || '_field_' || k AS key,
           CASE value_type
             WHEN 'number' THEN floor(random() * 100000)::BIGINT::VARCHAR
             WHEN 'date' THEN CASE WHEN random() < 0.1 THEN NULL ELSE strftime(
               (now() - to_milliseconds((random() * 400 * 86400000)::BIGINT)) AT TIME ZONE 'UTC',
               '%Y-%m-%dT%H:%M:%SZ') END
             ELSE 'val-' || (e % 500)
           END AS value,
           value_type, ${now} AS created_at, ${now} AS updated_at
    FROM range(1, ${N_ENTITIES + 1}) t(e), keys
  ) TO '${join(outDir, 'entity_metadata.parquet')}' (FORMAT parquet)`);

console.log(`Done in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
const counts = await connection.runAndReadAll(
  `SELECT (SELECT COUNT(*) FROM '${join(outDir, 'entities.parquet')}') AS entities,
          (SELECT COUNT(*) FROM '${join(outDir, 'entity_metadata.parquet')}') AS metadata`
);
console.log('Row counts:', counts.getRowObjectsJS()[0]);
connection.closeSync();
instance.closeSync();
