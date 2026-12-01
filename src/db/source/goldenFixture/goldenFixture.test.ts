import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DuckdbSourceAdapter } from '../duckdb';
import { createLineageRepository } from '../../lineageRepository';
import { parseColumnRef } from '../../../domain/columnLineage';
import { expandToRaw, groupSourcesByTable } from '../../../domain/lineage';
import type { SourceRef } from '../../../schemas/lineage';
import { e2eValues } from './e2eValues';
import {
  E2E_BUCKET_DIR,
  GOLDEN_BUCKET_DIR,
  GOLDEN_VALUES_DIR,
  SOURCE_HASH_FILE,
  fixtureSourceHash,
} from './goldenFixture';
import type { FixtureName } from './goldenFixture';

// The committed fixtures (fixtures/{golden,e2e}/bucket/): that they're current, that they hold
// their values exactly, and that their invented lineage is whole and agrees with those values.

const values = (table: string) => `read_parquet('${join(GOLDEN_VALUES_DIR, `${table}.parquet`)}')`;

// The metadata rows of one key, each with one of its sources in `table`, joined to that raw row.
function withRaw(key: string, table: string, select: string, where = 'TRUE'): string {
  return `SELECT m.entity_id, m.value, ${select} AS raw_value
    FROM (SELECT entity_id, value, unnest(_sources) AS s FROM lineage.entity_metadata
          WHERE key = '${key}' AND value IS NOT NULL) AS m
    JOIN raw."${table}" AS r ON r._dlt_id = m.s.row_id AND m.s."table" = 'raw.${table}'
    WHERE ${where}`;
}

// The same, with every column of the raw row.
function citedRows(key: string, table: string): string {
  return `SELECT m.entity_id, m.value, r.* FROM (SELECT entity_id, value, unnest(_sources) AS s
      FROM lineage.entity_metadata WHERE key = '${key}' AND value IS NOT NULL) AS m
    JOIN raw."${table}" AS r ON r._dlt_id = m.s.row_id AND m.s."table" = 'raw.${table}'`;
}

async function countIn(adapter: DuckdbSourceAdapter, sql: string): Promise<number> {
  const [row] = await adapter.query<{ n: number }>(`SELECT count(*) AS n FROM (${sql})`);
  return row?.n ?? -1;
}

describe.each([
  ['golden', GOLDEN_BUCKET_DIR],
  ['e2e', E2E_BUCKET_DIR],
] as Array<[FixtureName, string]>)('%s fixture', (name, bucket) => {
  let adapter: DuckdbSourceAdapter;

  beforeAll(async () => {
    adapter = await DuckdbSourceAdapter.create(bucket);
  });

  afterAll(async () => {
    await adapter.close();
  });

  it('is generated from the current values and generator', () => {
    const committed = readFileSync(join(bucket, SOURCE_HASH_FILE), 'utf8').trim();
    // Stale: run `bun scripts/generate-golden-fixture.ts` and commit fixtures/.
    expect(committed).toBe(fixtureSourceHash(name));
  });

  it('cites only rows that exist', async () => {
    const cited = `SELECT unnest(_sources) AS s FROM lineage.entities
      UNION ALL SELECT unnest(_sources) AS s FROM lineage.entity_metadata`;
    const tables = await adapter.query<{ table: string }>(
      `SELECT DISTINCT s."table" AS "table" FROM (${cited}) ORDER BY 1`
    );
    expect(tables.map(t => t.table)).toContain('raw.github_pull_events');
    for (const { table } of tables) {
      const existing = table.startsWith('raw.')
        ? `SELECT _dlt_id FROM raw."${table.slice(4)}"`
        : `SELECT CAST(_row_id AS VARCHAR) FROM lineage."${table}"`;
      const missing = await countIn(
        adapter,
        `SELECT DISTINCT s.row_id FROM (${cited}) WHERE s."table" = '${table}'
         AND s.row_id NOT IN (${existing})`
      );
      expect({ table, missing }).toEqual({ table, missing: 0 });
    }
  });

  it('names columns only in references the lineage view can parse', () => {
    const repo = createLineageRepository(
      adapter,
      adapter.listLineageTables(),
      adapter.listColumnMaps()
    );
    const maps = repo.columnMaps();
    expect(Object.keys(maps)).toEqual(['entities', 'entity_metadata']);
    const refs = Object.values(maps).flatMap(map => Object.values(map).flat());
    expect(refs.filter(ref => parseColumnRef(ref) === null)).toEqual([]);
  });
});

describe('e2e fixture', () => {
  let adapter: DuckdbSourceAdapter;

  beforeAll(async () => {
    adapter = await DuckdbSourceAdapter.create(E2E_BUCKET_DIR);
  });

  afterAll(async () => {
    await adapter.close();
  });

  it('holds the e2e entities and values exactly', async () => {
    const values = e2eValues();
    expect(await adapter.query('SELECT id, name, type FROM entities ORDER BY id')).toEqual(
      values.entities.map(({ id, name, type }) => ({ id, name, type }))
    );
    expect(
      await adapter.query(
        'SELECT entity_id, key, value, value_type FROM entity_metadata ORDER BY id'
      )
    ).toEqual(
      values.metadata.map(({ entity_id, key, value, value_type }) => ({
        entity_id,
        key,
        value,
        value_type,
      }))
    );
  });
});

describe('golden fixture', () => {
  let adapter: DuckdbSourceAdapter;

  beforeAll(async () => {
    adapter = await DuckdbSourceAdapter.create(GOLDEN_BUCKET_DIR);
  });

  afterAll(async () => {
    await adapter.close();
  });

  const count = (sql: string) => countIn(adapter, sql);

  it('holds the golden entities and values exactly', async () => {
    const entities = `SELECT id, name, type FROM entities`;
    const golden = `SELECT id, name, type FROM ${values('entities')}`;
    expect(
      await count(`(${entities} EXCEPT ALL ${golden}) UNION ALL (${golden} EXCEPT ALL ${entities})`)
    ).toBe(0);
    const metadata = `SELECT entity_id, key, value, value_type FROM entity_metadata`;
    const goldenMetadata = `SELECT entity_id, key, value, value_type FROM ${values('entity_metadata')}`;
    expect(
      await count(
        `(${metadata} EXCEPT ALL ${goldenMetadata}) UNION ALL (${goldenMetadata} EXCEPT ALL ${metadata})`
      )
    ).toBe(0);
    expect(await count(`SELECT 1 FROM entities`)).toBe(12461);
  });

  describe('raw values agree with the values citing them', () => {
    const textChecks: Array<[string, string, string]> = [
      ['ticket_type', 'jira_issues', `json_extract_string(r.fields, '$.issuetype.name')`],
      ['priority', 'jira_issues', `json_extract_string(r.fields, '$.priority.name')`],
      ['assignee', 'jira_issues', `json_extract_string(r.fields, '$.assignee.name')`],
      ['repo', 'github_pulls', `json_extract_string(r.base, '$.repo')`],
      ['pr_number', 'github_pulls', `CAST(r.number AS VARCHAR)`],
      ['creator', 'github_pulls', `json_extract_string(r."user", '$.login')`],
      ['branch', 'github_pulls', `json_extract_string(r.head, '$.ref')`],
      ['target_branch', 'github_pulls', `json_extract_string(r.base, '$.ref')`],
      ['title', 'github_pulls', 'r.title'],
      [
        'state',
        'github_pulls',
        `CASE WHEN r.merged_at IS NOT NULL THEN 'MERGED' WHEN r.state = 'closed' THEN 'CLOSED' ELSE 'OPEN' END`,
      ],
      ['lines_changed', 'github_pull_details', 'CAST(r.additions + r.deletions AS VARCHAR)'],
    ];
    const timeChecks: Array<[string, string, string]> = [
      ['jira_created_at', 'jira_issues', `json_extract_string(r.fields, '$.created')`],
      ['created_at', 'github_pulls', 'r.created_at'],
      ['resolved_at', 'github_pulls', 'r.closed_at'],
      ['merged_to_main_at', 'github_pulls', 'r.merged_at'],
    ];

    it.each(textChecks)('%s', async (key, table, expr) => {
      expect(await count(withRaw(key, table, expr))).toBeGreaterThan(0);
      expect(await count(withRaw(key, table, expr, `raw_value IS DISTINCT FROM m.value`))).toBe(0);
    });

    it.each(timeChecks)('%s', async (key, table, expr) => {
      const differs = `CAST(raw_value AS TIMESTAMPTZ) IS DISTINCT FROM CAST(value AS TIMESTAMPTZ)`;
      expect(await count(withRaw(key, table, expr))).toBeGreaterThan(0);
      expect(await count(`SELECT * FROM (${withRaw(key, table, expr)}) WHERE ${differs}`)).toBe(0);
    });

    it.each([
      ['jira_todo_at', 'To Do'],
      ['jira_in_progress_at', 'In Progress'],
      ['quality_inspection_at', 'In QA'],
      ['ready_for_release_at', 'Ready for Production'],
      ['jira_done_at', 'Done'],
    ])('%s is a change into %s in the status history', async (key, status) => {
      const entered = `EXISTS (SELECT 1 FROM unnest(CAST(json_extract(r.changelog, '$.histories') AS JSON[])) AS h(x)
        WHERE json_extract_string(x, '$.items[0].toString') = '${status}'
          AND CAST(json_extract_string(x, '$.created') AS TIMESTAMPTZ) = CAST(m.value AS TIMESTAMPTZ))`;
      expect(await count(withRaw(key, 'jira_issues', entered))).toBeGreaterThan(0);
      expect(
        await count(`SELECT * FROM (${withRaw(key, 'jira_issues', entered)}) WHERE NOT raw_value`)
      ).toBe(0);
    });

    // Aggregates over every row of one raw table a metadata value cites.
    async function aggregateMismatches(
      key: string,
      table: string,
      aggregate: string,
      compare: string
    ) {
      return count(`SELECT entity_id, value, ${aggregate} AS raw_value
        FROM (${citedRows(key, table)}) AS j GROUP BY entity_id, value
        HAVING NOT (${compare})`);
    }

    it('review counts and times', async () => {
      const time = (agg: string) => `CAST(value AS TIMESTAMPTZ) = ${agg}(submitted_at)`;
      expect(
        await aggregateMismatches(
          'review_count',
          'github_reviews',
          'count(*)',
          'CAST(value AS INT) = count(*)'
        )
      ).toBe(0);
      expect(
        await aggregateMismatches(
          'first_review_at',
          'github_reviews',
          'min(submitted_at)',
          time('min')
        )
      ).toBe(0);
      expect(
        await aggregateMismatches(
          'last_review_at',
          'github_reviews',
          'max(submitted_at)',
          time('max')
        )
      ).toBe(0);
      // Reviews at the same time come in id order.
      const first = 'arg_min(author, [epoch(submitted_at), id])';
      const last = 'arg_max(author, [epoch(submitted_at), id])';
      expect(
        await aggregateMismatches('first_reviewer', 'github_reviews', first, `value = ${first}`)
      ).toBe(0);
      expect(
        await aggregateMismatches('last_reviewer', 'github_reviews', last, `value = ${last}`)
      ).toBe(0);
    });

    it('first commit times', async () => {
      const first = `min(CAST(json_extract_string("commit", '$.author.date') AS TIMESTAMPTZ))`;
      expect(
        await aggregateMismatches(
          'first_commit_at',
          'github_pull_commits',
          first,
          `CAST(value AS TIMESTAMPTZ) = ${first}`
        )
      ).toBe(0);
    });

    it('worded comments are review bodies plus review comments', async () => {
      const worded = await adapter.query<{ value: string; bodies: number; comments: number }>(
        `SELECT m.value, count(*) FILTER (WHERE rv.body <> '') AS bodies, any_value(d.review_comments) AS comments
         FROM (SELECT entity_id, value, unnest(_sources) AS s FROM lineage.entity_metadata
               WHERE key = 'worded_comment_count') AS m
         LEFT JOIN raw.github_reviews AS rv ON rv._dlt_id = m.s.row_id
         LEFT JOIN raw.github_pull_details AS d ON d._dlt_id = m.s.row_id
         GROUP BY m.entity_id, m.value`
      );
      expect(worded.length).toBe(8519);
      expect(worded.filter(w => Number(w.value) !== w.bodies + w.comments)).toEqual([]);
    });

    it('draft events', async () => {
      const pulls = await adapter.query<{ value: string; events: string[]; draft: boolean }>(
        `SELECT m.value, coalesce(list(e.event ORDER BY e.created_at, e.id)
             FILTER (WHERE e.event IS NOT NULL), []) AS events, bool_or(p.draft) AS draft
         FROM (SELECT entity_id, value, unnest(_sources) AS s FROM lineage.entity_metadata
               WHERE key = 'times_set_to_draft') AS m
         LEFT JOIN raw.github_pull_events AS e ON e._dlt_id = m.s.row_id
         LEFT JOIN raw.github_pulls AS p ON p._dlt_id = m.s.row_id
         GROUP BY m.entity_id, m.value`
      );
      expect(pulls.length).toBe(8519);
      // Opening as a draft has no event: it shows as a first ready, or as a draft never readied.
      const drafted = ({ events, draft }: { events: string[]; draft: boolean }) => {
        const draftish = events.filter(e => e === 'convert_to_draft' || e === 'ready_for_review');
        if (draftish.length === 0) return draft ? 1 : 0;
        const openedAsDraft = draftish[0] === 'ready_for_review' ? 1 : 0;
        return openedAsDraft + draftish.filter(e => e === 'convert_to_draft').length;
      };
      expect(pulls.filter(p => drafted(p) !== Number(p.value))).toEqual([]);
    });

    it('a release pull request took each merge commit to main', async () => {
      const released = `SELECT m.entity_id, c.sha, own.merge_commit_sha
        FROM (SELECT entity_id, unnest(_sources) AS s FROM lineage.entity_metadata
              WHERE key = 'merged_to_main_at') AS m
        JOIN raw.github_pull_commits AS c ON c._dlt_id = m.s.row_id
        JOIN (SELECT _row_id, unnest(_sources) AS s FROM lineage.entities) AS e ON e._row_id = m.entity_id
        JOIN raw.github_pulls AS own ON own._dlt_id = e.s.row_id`;
      expect(await count(released)).toBeGreaterThan(4000);
      expect(await count(`SELECT * FROM (${released}) WHERE sha <> merge_commit_sha`)).toBe(0);
    });
  });

  it.each([
    ['a ticket', '1', ['raw.jira_issues']],
    ['a pull request', '4324', ['raw.github_pulls']],
    ['a WIP snapshot, through its tickets', '12461', ['raw.jira_issues']],
  ])('traces %s to raw', async (_label, id, rawTables) => {
    const repo = createLineageRepository(
      adapter,
      adapter.listLineageTables(),
      adapter.listColumnMaps()
    );
    const row = await repo.getRow('entities', id);
    const start = groupSourcesByTable((row?.values._sources ?? []) as SourceRef[]);
    const { leaves } = await expandToRaw(start, (table, ids) => repo.getSources(table, ids));
    expect(Object.keys(leaves)).toEqual(rawTables);
  });
});
