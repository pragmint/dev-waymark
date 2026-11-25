// The container's entry point: read the inputs the runner staged, compute each ticket's lead time,
// and write it with the contract's column types. DuckDB is only the Parquet reader and writer here.
import {
  DuckDBConnection,
  DuckDBInstance,
  type DuckDBValue,
  listValue,
  mapValue,
  structValue,
} from '@duckdb/node-api';
import { readJobEnv } from './contract';
import {
  type EntityRow,
  type MetadataRow,
  type TicketLeadTimeRow,
  ticketLeadTime,
} from './ticketLeadTime';

type Row = Record<string, DuckDBValue>;

const OUTPUT_TABLE = `
  CREATE TABLE output (
    _row_id BIGINT,
    _sources STRUCT("table" VARCHAR, row_id VARCHAR)[],
    _fields MAP(VARCHAR, VARCHAR[]),
    change_count BIGINT,
    first_change_at VARCHAR,
    last_merged_at VARCHAR,
    lead_time_hours DOUBLE
  )`;

// The times are appended as iso_utc text and written as timestamps, which the runner turns into
// date metadata, as it does the SQL job's.
const OUTPUT_SELECT = `
  SELECT * REPLACE (
    cast(first_change_at AS TIMESTAMPTZ) AS first_change_at,
    cast(last_merged_at AS TIMESTAMPTZ) AS last_merged_at
  )
  FROM output`;

const sqlString = (value: string) => `'${value.replaceAll("'", "''")}'`;

function bigintOrNull(value: DuckDBValue): bigint | null {
  return typeof value === 'bigint' ? value : null;
}

function textOrNull(value: DuckDBValue): string | null {
  return typeof value === 'string' ? value : null;
}

function bigintColumn(row: Row, column: string): bigint {
  const value = bigintOrNull(row[column]);
  if (value === null) {
    throw new Error(`${column} must be a BIGINT, got ${String(row[column])}`);
  }
  return value;
}

async function readRows(con: DuckDBConnection, uri: string, columns: string[]): Promise<Row[]> {
  const select = columns.map(column => `"${column}"`).join(', ');
  const reader = await con.runAndReadAll(`SELECT ${select} FROM read_parquet(${sqlString(uri)})`);
  return reader.getRowObjects();
}

function toEntity(row: Row): EntityRow {
  return { _row_id: bigintColumn(row, '_row_id'), created_at: textOrNull(row.created_at) };
}

function toMetadata(row: Row): MetadataRow {
  return {
    entity_id: bigintOrNull(row.entity_id),
    entity_type: textOrNull(row.entity_type),
    key: textOrNull(row.key),
    value: textOrNull(row.value),
  };
}

function isoUtcOrNull(millis: number | null): string | null {
  return millis === null ? null : new Date(millis).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function appendNullable<T>(append: (value: T) => void, appendNull: () => void, value: T | null) {
  if (value === null) {
    appendNull();
  } else {
    append(value);
  }
}

async function writeRows(con: DuckDBConnection, rows: TicketLeadTimeRow[], uri: string) {
  await con.run(OUTPUT_TABLE);
  const appender = await con.createAppender('output');
  const appendNull = () => appender.appendNull();
  for (const row of rows) {
    appender.appendBigInt(row._row_id);
    appender.appendList(listValue(row._sources.map(source => structValue(source))));
    appender.appendMap(
      mapValue(Object.entries(row._fields).map(([key, refs]) => ({ key, value: listValue(refs) })))
    );
    appender.appendBigInt(row.change_count);
    for (const time of [row.first_change_at, row.last_merged_at]) {
      appendNullable(value => appender.appendVarchar(value), appendNull, isoUtcOrNull(time));
    }
    appendNullable(value => appender.appendDouble(value), appendNull, row.lead_time_hours);
    appender.endRow();
  }
  appender.closeSync();
  await con.run(`COPY (${OUTPUT_SELECT}) TO ${sqlString(uri)} (FORMAT parquet)`);
}

async function main() {
  const env = readJobEnv(process.env);
  const instance = await DuckDBInstance.create(':memory:');
  const con = await instance.connect();
  try {
    const entities = await readRows(con, env.inputs.entities, ['_row_id', 'created_at']);
    const metadata = await readRows(con, env.inputs.entity_metadata, [
      'entity_id',
      'entity_type',
      'key',
      'value',
    ]);
    const rows = ticketLeadTime(entities.map(toEntity), metadata.map(toMetadata));
    await writeRows(con, rows, env.output);
  } finally {
    con.closeSync();
    instance.closeSync();
  }
}

await main();
