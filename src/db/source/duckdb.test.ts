import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEntityRepository } from '../entityRepository';
import { emptyTree, makeGroup, makeLeaf, makeNot } from '../../schemas/filterTree';
import type { FilterTree } from '../../schemas/filterTree';
import {
  DuckdbSourceAdapter,
  parseParquetLocation,
  rawLocationFor,
  tableNamesFromPaths,
} from './duckdb';
import type { SourceDataAdapter } from './adapter';
import { e2eValues } from './goldenFixture/e2eValues';
import { E2E_BUCKET_DIR } from './goldenFixture/goldenFixture';
import { SqliteSourceAdapter } from './sqlite';

// The repository's queries over the committed e2e fixture, checked against its values
// (e2eValues.ts) worked out here directly.

const values = e2eValues();
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const desc = (ids: number[]) => [...ids].sort((a, b) => b - a);
const TICKETS = range(1, 25);
const PULLS = range(26, 50);

function metadataOf(id: number, keys?: string[]) {
  return values.metadata
    .filter(m => m.entity_id === id && (!keys || keys.includes(m.key)))
    .map(({ key, value, value_type }) => ({ key, value, value_type }));
}

describe('DuckdbSourceAdapter', () => {
  let duckdb: DuckdbSourceAdapter;
  let repo: ReturnType<typeof createEntityRepository>;

  beforeAll(async () => {
    duckdb = await DuckdbSourceAdapter.create(`file://${E2E_BUCKET_DIR}/`);
    repo = createEntityRepository(duckdb);
  });

  afterAll(async () => {
    await duckdb.close();
  });

  const trees: Array<[string, FilterTree, number[]]> = [
    ['no filter', emptyTree(), [...TICKETS, ...PULLS]],
    ['entity type', makeGroup('AND', [makeLeaf('entity_type', 'eq', 'jira_ticket')]), TICKETS],
    [
      'entity name contains',
      makeGroup('AND', [makeLeaf('entity_name', 'contains', 'TH-001')]),
      range(10, 19),
    ],
    [
      'numeric comparison',
      makeGroup('AND', [makeLeaf('total_lead_time_seconds', 'gte', '60000')]),
      range(10, 25),
    ],
    [
      'negated group',
      makeNot(makeGroup('AND', [makeLeaf('entity_type', 'eq', 'github_pr')])),
      TICKETS,
    ],
    [
      'OR group',
      makeGroup('OR', [
        makeLeaf('entity_type', 'eq', 'github_pr'),
        makeLeaf('entity_name', 'contains', 'TH-0001'),
      ]),
      [1, ...PULLS],
    ],
  ];

  it.each(trees)('lists and counts: %s', async (_name, tree, ids) => {
    const listed = await repo.list(tree);
    expect(listed.map(e => e.id)).toEqual(desc(ids));
    for (const entity of listed) {
      expect(
        entity.metadata.map(({ key, value, value_type }) => ({ key, value, value_type }))
      ).toEqual(expect.arrayContaining(metadataOf(entity.id)));
      expect(entity.metadata).toHaveLength(metadataOf(entity.id).length);
    }
    expect(await repo.count(tree)).toBe(ids.length);
  });

  it.each(trees)('offers the keys of the matched entities: %s', async (_name, tree, ids) => {
    const keys = new Set(ids.flatMap(id => metadataOf(id).map(m => m.key)));
    const available = await repo.getAvailableFilters(tree);
    const entityFields = ['entity_created_at', 'entity_name', 'entity_type'];
    expect(available.map(f => f.key).sort()).toEqual([...entityFields, ...keys].sort());
  });

  it('compares numbers as numbers on every numeric key', async () => {
    const numeric = [
      ...new Set(values.metadata.filter(m => m.value_type === 'number').map(m => m.key)),
    ];
    expect(numeric.length).toBeGreaterThan(2);
    for (const key of numeric) {
      const expected = values.metadata.filter(m => m.key === key && Number(m.value) >= 5).length;
      expect({
        key,
        count: await repo.count(makeGroup('AND', [makeLeaf(key, 'gte', '5')])),
      }).toEqual({ key, count: expected });
    }
  });

  it('lists with keys, limit and cursor', async () => {
    const listed = await repo.list(emptyTree(), { keys: ['ticket_type'], limit: 3, afterId: 20 });
    expect(listed.map(e => e.id)).toEqual([19, 18, 17]);
    for (const entity of listed) {
      expect(entity.metadata.map(m => m.value)).toEqual(
        metadataOf(entity.id, ['ticket_type']).map(m => m.value)
      );
    }
  });

  it('pages, looks up and lists', async () => {
    const paged = await repo.listPaged(emptyTree(), { limit: 5, offset: 5 });
    expect(paged.total).toBe(50);
    expect(paged.pageEntities.map(e => e.id)).toEqual([45, 44, 43, 42, 41]);
    const first = await repo.get(1);
    expect(first?.name).toBe('TH-0001');
    expect(first?.metadata).toHaveLength(metadataOf(1).length);
    expect(await repo.get(999999)).toBeNull();
    expect(await repo.listEntityTypes()).toEqual(['github_pr', 'jira_ticket']);
    expect(await repo.listMetadataKeys('jira_ticket')).toEqual(
      [...new Set(metadataOf(1).map(m => m.key))].sort()
    );
  });

  it('handles an id list too long for per-id placeholders', async () => {
    const ids = Array.from({ length: 70000 }, (_, i) => i + 1);
    const { sql, params } = duckdb.inList('id', ids);
    const rows = await duckdb.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM entities WHERE ${sql}`,
      params
    );
    expect(rows[0]?.total).toBe(50);
  });

  it('runs concurrent queries', async () => {
    const counts = await Promise.all(Array.from({ length: 8 }, () => repo.count(emptyTree())));
    expect(new Set(counts).size).toBe(1);
  });

  it('rejects writes', async () => {
    await expect(duckdb.execute()).rejects.toThrow('read-only');
  });

  it('fails at startup when the Parquet files are missing', async () => {
    await expect(
      DuckdbSourceAdapter.create(join(tmpdir(), 'waymark-missing-source'))
    ).rejects.toThrow();
  });
});

describe('parseParquetLocation', () => {
  it('strips the file scheme and trailing slashes', () => {
    expect(parseParquetLocation('file:///data/run/')).toBe('/data/run');
  });

  it('leaves bucket URLs alone', () => {
    expect(parseParquetLocation('s3://bucket/run')).toBe('s3://bucket/run');
  });
});

describe('table discovery', () => {
  it('names flat and nested Parquet tables, skipping dlt bookkeeping', () => {
    expect(tableNamesFromPaths(['/r/tables/b.parquet', '/r/tables/a.parquet'], false)).toEqual([
      'a',
      'b',
    ]);
    expect(
      tableNamesFromPaths(
        ['/r/raw/jira/1.parquet', '/r/raw/jira/2.parquet', '/r/raw/_dlt_loads/1.parquet'],
        true
      )
    ).toEqual(['jira']);
  });

  it('skips names that would need quoting', () => {
    expect(
      tableNamesFromPaths(['/r/tables/bad"name.parquet', '/r/tables/ok.parquet'], false)
    ).toEqual(['ok']);
  });

  it('finds the raw folder beside tables/', () => {
    expect(rawLocationFor('/bucket/runs/r1/tables')).toBe('/bucket/runs/r1/raw');
  });
});

describe('sources without lineage', () => {
  it('leave listLineageTables undefined', () => {
    const sqlite: SourceDataAdapter = new SqliteSourceAdapter(':memory:', true);
    expect(sqlite.listLineageTables).toBeUndefined();
  });
});
