import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createEntityRepository } from './entityRepository';
import { createTestSource } from './source/testSource';
import type { DuckdbSourceAdapter } from './source/duckdb';
import type { TestMetadata, TestRows } from './source/testSource';
import { groupEntities, seriesQueryFor } from '../domain/chartDataBuilder';
import { emptyTree, makeGroup, makeLeaf } from '../schemas/filterTree';
import type { FilterTree } from '../schemas/filterTree';
import type { GroupedSeries } from '../schemas/chartSeries';
import type {
  AggregationFunction,
  TimeBucket,
  VisualizationConfig,
} from '../schemas/visualization';

// aggregateSeries computes in SQL what groupEntities computes over loaded
// entities. Each case runs both over the same source, the reference reading
// the entities through repo.list as charts used to.

// A small deterministic generator, so a failure reproduces.
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

const DATES = [
  '2024-01-07T23:59:59Z', // a Sunday: still the week of 2024-01-01
  '2024-01-08T00:00:00Z',
  '2024-03-31T12:00:00.250Z',
  '2024-04-01',
  '2024-06-15T08:30:00Z',
  '2024-12-31T23:59:59.999Z',
  '2025-01-01T00:00:00Z',
  '2025-02-28T10:00:00Z',
];
const NUMBERS = ['1', '2.5', ' 12 ', '0', '-3', '100', '1e3', '', 'n/a'];
const TEAMS = ['Alpha', 'Beta', 'Gamma', ''];

function pick<T>(next: () => number, values: T[]): T {
  return values[Math.floor(next() * values.length)];
}

function sourceRows(): TestRows {
  const next = generator(42);
  const rows: TestRows = { entities: [], metadata: [] };
  for (let id = 1; id <= 400; id++) {
    rows.entities.push({ id, name: `E-${id}`, type: id % 3 === 0 ? 'bug' : 'story' });
    const value = (key: string, values: string[], value_type: string, missing = 0.1): void => {
      const roll = next();
      if (roll < missing) return; // no row at all
      const row: TestMetadata = { entity_id: id, key, value_type, value: pick(next, values) };
      if (roll < missing * 1.5) row.value = null;
      rows.metadata.push(row);
    };
    value('team', TEAMS, 'string');
    value('opened_at', [...DATES, '', 'not a date'], 'date');
    value('merged_at', DATES, 'date', 0.2);
    value('points', NUMBERS, 'number');
    value('extra', NUMBERS, 'number');
  }
  return rows;
}

const BUCKETS: TimeBucket[] = ['day', 'week', 'month', 'quarter', 'year'];
const NUMERIC_AGGS: AggregationFunction[] = ['sum', 'avg', 'min', 'max', 'median', 'p90'];

type Case = { name: string; config: VisualizationConfig };

function cases(): Case[] {
  const groupings: Array<[string, Partial<VisualizationConfig>]> = [
    ...BUCKETS.map((bucket): [string, Partial<VisualizationConfig>] => [
      `by ${bucket}`,
      { xAxis: { metadataKey: 'merged_at', type: 'date', timeBucket: bucket } },
    ]),
    ['by team', { category: { metadataKey: 'team' } }],
    ['ungrouped', {}],
  ];
  const metrics: Array<[string, Partial<VisualizationConfig>, AggregationFunction[]]> = [
    ['count', {}, ['count']],
    ['points', { yAxis: { metadataKey: 'points', type: 'number' } }, NUMERIC_AGGS],
    [
      'duration',
      {
        derivedMetric: {
          name: 'Lead time',
          type: 'duration',
          startMetadataKey: 'opened_at',
          endMetadataKey: 'merged_at',
          unit: 'days',
        },
      },
      NUMERIC_AGGS,
    ],
    [
      'points + extra',
      { derivedMetric: { name: 'Total', type: 'sum', metadataKeys: ['points', 'extra'] } },
      ['sum', 'avg'],
    ],
    ['no value', {}, ['avg']],
  ];
  const all: Case[] = [];
  for (const [groupName, group] of groupings) {
    for (const [metricName, metric, aggregations] of metrics) {
      for (const fn of aggregations) {
        all.push({
          name: `${fn} of ${metricName}, ${groupName}`,
          config: { chartType: 'bar', aggregation: { function: fn }, ...group, ...metric },
        });
      }
    }
  }
  all.push({
    name: 'avg of points with a measure transform, by team',
    config: {
      chartType: 'bar',
      category: { metadataKey: 'team' },
      aggregation: { function: 'avg' },
      yAxis: { metadataKey: 'points', type: 'number' },
      measureTransform: { divisor: 8, unitLabel: 'days' },
    },
  });
  return all;
}

function byLabel(series: GroupedSeries): GroupedSeries['groups'] {
  return [...series.groups].sort((a, b) => a.label.localeCompare(b.label));
}

function expectSameSeries(actual: GroupedSeries, expected: GroupedSeries): void {
  expect(actual.excludedCount).toBe(expected.excludedCount);
  const actualGroups = byLabel(actual);
  const expectedGroups = byLabel(expected);
  expect(actualGroups.map(g => g.label)).toEqual(expectedGroups.map(g => g.label));
  actualGroups.forEach((group, i) => {
    const want = expectedGroups[i].value;
    // Summation order differs between SQL and JS; allow for float rounding.
    expect(Math.abs(group.value - want)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(want)));
  });
}

describe('aggregateSeries', () => {
  let source: DuckdbSourceAdapter;
  let repo: ReturnType<typeof createEntityRepository>;

  beforeAll(async () => {
    source = await createTestSource(sourceRows());
    repo = createEntityRepository(source);
  });

  afterAll(async () => {
    await source.close();
  });

  const trees: Array<[string, FilterTree]> = [
    ['every entity', emptyTree()],
    [
      'a filtered population',
      makeGroup('AND', [makeLeaf('entity_type', 'eq', 'story'), makeLeaf('team', 'eq', 'Alpha')]),
    ],
  ];

  for (const [treeName, tree] of trees) {
    for (const { name, config } of cases()) {
      it(`matches groupEntities: ${name}, ${treeName}`, async () => {
        const [actual, entities] = await Promise.all([
          repo.aggregateSeries(tree, seriesQueryFor(config)),
          repo.list(tree),
        ]);
        expectSameSeries(actual, groupEntities(entities, config));
      });
    }
  }

  it('finds the dataset non-trivial', async () => {
    const config: VisualizationConfig = {
      chartType: 'bar',
      xAxis: { metadataKey: 'merged_at', type: 'date', timeBucket: 'week' },
      aggregation: { function: 'count' },
    };
    const series = await repo.aggregateSeries(emptyTree(), seriesQueryFor(config));
    expect(series.groups.length).toBeGreaterThan(5);
    expect(series.excludedCount).toBeGreaterThan(0);
  });
});

describe('aggregateSeries dates', () => {
  it('leaves out a date that is not ISO 8601, which JavaScript would read as a year', async () => {
    const source = await createTestSource({
      entities: [
        { id: 1, name: 'A', type: 't' },
        { id: 2, name: 'B', type: 't' },
      ],
      metadata: [
        { entity_id: 1, key: 'done_at', value: '7020', value_type: 'date' },
        { entity_id: 2, key: 'done_at', value: '2024-05-02T00:00:00Z', value_type: 'date' },
      ],
    });
    try {
      const config: VisualizationConfig = {
        chartType: 'bar',
        xAxis: { metadataKey: 'done_at', type: 'date', timeBucket: 'year' },
        aggregation: { function: 'count' },
      };
      const series = await createEntityRepository(source).aggregateSeries(
        emptyTree(),
        seriesQueryFor(config)
      );
      expect(series).toEqual({ groups: [{ label: '2024', value: 1 }], excludedCount: 1 });
    } finally {
      await source.close();
    }
  });
});
