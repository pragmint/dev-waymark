import { dltId } from './random';

// A raw table as dlt writes it: the source's records with `_dlt_load_id` and `_dlt_id` added.
// Nested objects stay JSON text (the extract runs with max_table_nesting = 0).

export type Row = Record<string, unknown>;

export type RawTable = {
  name: string;
  /** Column → DuckDB type, in the order the Parquet file lists them. */
  columns: Record<string, string>;
  rows: Row[];
  /** The column the file is sorted by. */
  orderBy: string;
};

/** When the invented extract ran: just after the golden dataset's last value. */
export const EXTRACT_AT = new Date('2026-06-05T02:00:00Z');
export const EXTRACT_ID = '20260605T020000Z';

/** A dlt load id: the load's start as fractional unix seconds. */
export function loadId(offsetSeconds: number): string {
  return `${EXTRACT_AT.getTime() / 1000 + offsetSeconds}.${String(offsetSeconds * 7919).padStart(6, '0')}`;
}

export const DLT_COLUMNS = { _dlt_load_id: 'VARCHAR', _dlt_id: 'VARCHAR' } as const;

/** A raw row: the record, its load, and a dlt id seeded by its table and natural key. */
export function rawRow(table: string, key: string, load: string, record: Row): Row {
  return { ...record, _dlt_load_id: load, _dlt_id: dltId(`${table}:${key}`) };
}

export function iso(date: Date): string {
  return date.toISOString();
}

/** An ISO timestamp without milliseconds, as GitHub writes them. */
export function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

/** A point `fraction` of the way from `start` to `end`. */
export function between(start: Date, end: Date, fraction: number): Date {
  return new Date(start.getTime() + (end.getTime() - start.getTime()) * fraction);
}
