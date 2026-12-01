import { DuckDBInstance } from '@duckdb/node-api';
import { join } from 'node:path';

// The golden dataset's values (fixtures/golden/values/), which the fixture keeps exactly:
// its entities and every metadata value, in their original order.

export type GoldenEntity = { id: number; name: string; type: string };
export type GoldenMetadata = {
  ordinal: number;
  entity_id: number;
  key: string;
  value: string | null;
  value_type: string;
};

/** One entity and its values by key; a key it lacks is undefined, one it holds as null is null. */
export type GoldenRecord = GoldenEntity & { values: Map<string, string | null> };

export type Golden = {
  entities: GoldenRecord[];
  metadata: GoldenMetadata[];
  byType: (type: string) => GoldenRecord[];
  /** The jira_ticket entity of a ticket key. */
  ticketByKey: Map<string, GoldenRecord>;
};

export const TICKET = 'jira_ticket';
export const PULL = 'github_pr';
export const WIP = 'wip_snapshot';

async function readRows<T>(path: string, orderBy: string): Promise<T[]> {
  const instance = await DuckDBInstance.create(':memory:');
  const connection = await instance.connect();
  try {
    const reader = await connection.runAndReadAll(
      `SELECT * FROM read_parquet('${path.replace(/'/g, "''")}') ORDER BY ${orderBy}`
    );
    return reader.getRowObjectsJS().map(row => {
      const plain: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) {
        plain[key] = typeof value === 'bigint' ? Number(value) : value;
      }
      return plain as T;
    });
  } finally {
    connection.closeSync();
    instance.closeSync();
  }
}

export async function loadGolden(valuesDir: string): Promise<Golden> {
  const entityRows = await readRows<GoldenEntity>(join(valuesDir, 'entities.parquet'), 'id');
  const metadata = await readRows<GoldenMetadata>(
    join(valuesDir, 'entity_metadata.parquet'),
    'ordinal'
  );
  return goldenOf(entityRows, metadata);
}

/** A dataset of entities and values, in the golden dataset's key vocabulary. */
export function goldenOf(entityRows: GoldenEntity[], metadata: GoldenMetadata[]): Golden {
  const entities: GoldenRecord[] = entityRows.map(e => ({ ...e, values: new Map() }));
  const byId = new Map(entities.map(e => [e.id, e]));
  for (const m of metadata) byId.get(m.entity_id)?.values.set(m.key, m.value);
  const ticketByKey = new Map(entities.filter(e => e.type === TICKET).map(e => [e.name, e]));
  return {
    entities,
    metadata,
    byType: type => entities.filter(e => e.type === type),
    ticketByKey,
  };
}

/** A value as a date, or undefined when it's missing, null or not a date. */
export function dateOf(record: GoldenRecord, key: string): Date | undefined {
  const value = record.values.get(key);
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function textOf(record: GoldenRecord, key: string): string | undefined {
  return record.values.get(key) ?? undefined;
}

export function numberOf(record: GoldenRecord, key: string): number {
  const value = Number(record.values.get(key) ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/** `a<b|c<d` window lists, as the golden windows fields hold them. */
export function windowsOf(record: GoldenRecord, key: string): Array<[Date, Date]> {
  const value = record.values.get(key);
  if (!value) return [];
  return value.split('|').flatMap(window => {
    const [start, end] = window.split('<').map(part => new Date(part));
    return start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())
      ? [[start, end] as [Date, Date]]
      : [];
  });
}

/** The earliest of some dates, ignoring missing ones. */
export function earliest(dates: Array<Date | undefined>): Date | undefined {
  const present = dates.filter((d): d is Date => d !== undefined);
  return present.length === 0 ? undefined : new Date(Math.min(...present.map(d => d.getTime())));
}

export function latest(dates: Array<Date | undefined>): Date | undefined {
  const present = dates.filter((d): d is Date => d !== undefined);
  return present.length === 0 ? undefined : new Date(Math.max(...present.map(d => d.getTime())));
}

/** A ticket's project key: `TH` of `TH-0420`. */
export function projectOf(ticketKey: string): string {
  return ticketKey.split('-')[0] ?? ticketKey;
}
