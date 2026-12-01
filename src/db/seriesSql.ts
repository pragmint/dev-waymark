import type { SqlParam } from './source/duckdb';
import type { SeriesGroup, SeriesMetric, SeriesQuery } from '../schemas/chartSeries';
import type { AggregationFunction, TimeBucket } from '../schemas/visualization';

// The SQL behind entityRepository.aggregateSeries: a chart's grouped series,
// computed in DuckDB so only one row per label leaves the database. It must
// match groupEntities in src/domain/chartDataBuilder.ts, the same computation
// over loaded entities; seriesSql.test.ts checks one against the other.
//
// Shape: the filtered population, each entity's few relevant metadata values
// pivoted into columns (k0, k1, …), then a label and a value per entity. Rows
// missing either are counted as excluded; the rest are grouped and aggregated.

// Dates must be ISO 8601, as pipeline/CONTRACT.md requires; anything else has
// no bucket. An empty value is missing, as it is in groupEntities.
function timestamp(column: string): string {
  return `TRY_CAST(NULLIF(${column}, '') AS TIMESTAMPTZ)`;
}

// The labels bucketDate produces. The source session runs in UTC.
function bucketLabel(column: string, bucket: TimeBucket): string {
  const ts = timestamp(column);
  switch (bucket) {
    case 'day':
      return `strftime(${ts}, '%Y-%m-%d')`;
    case 'week':
      return `'Week of ' || strftime(date_trunc('week', ${ts}), '%Y-%m-%d')`;
    case 'month':
      return `strftime(${ts}, '%Y-%m')`;
    case 'quarter':
      return `strftime(${ts}, '%Y') || '-Q' || quarter(${ts})`;
    case 'year':
      return `strftime(${ts}, '%Y')`;
  }
}

// JavaScript's Number(): surrounding space is ignored and a blank string is 0.
function number(column: string): string {
  return `(CASE WHEN trim(${column}) = '' THEN 0 ELSE TRY_CAST(${column} AS DOUBLE) END)`;
}

const QUANTILES: Partial<Record<AggregationFunction, number>> = {
  median: 0.5,
  p75: 0.75,
  p85: 0.85,
  p90: 0.9,
  p95: 0.95,
  p99: 0.99,
};

// quantile_cont interpolates linearly between ranks, as percentile() does.
function aggregateSql(fn: AggregationFunction): string {
  const quantile = QUANTILES[fn];
  if (quantile !== undefined) return `quantile_cont(v, ${quantile})`;
  return fn === 'count' ? 'count(*)' : `${fn}(v)`;
}

function groupKeys(group: SeriesGroup): string[] {
  return group.kind === 'none' ? [] : [group.key];
}

function metricKeys(metric: SeriesMetric): string[] {
  switch (metric.kind) {
    case 'number':
      return [metric.key];
    case 'duration':
      return [metric.startKey, metric.endKey];
    case 'sum':
      return metric.keys;
    default:
      return [];
  }
}

function labelSql(group: SeriesGroup, column: (key: string) => string): string {
  switch (group.kind) {
    case 'timeBucket':
      return bucketLabel(column(group.key), group.bucket);
    case 'category':
      return column(group.key);
    case 'none':
      return 'CAST(NULL AS VARCHAR)';
  }
}

function metricSql(metric: SeriesMetric, column: (key: string) => string, scale: number): string {
  switch (metric.kind) {
    case 'count':
      return '1';
    case 'number':
      return `${number(column(metric.key))} * ${scale}`;
    case 'duration': {
      const ms = (key: string) => `epoch_ms(${timestamp(column(key))})`;
      return `(${ms(metric.endKey)} - ${ms(metric.startKey)}) / 1000.0 * ${scale}`;
    }
    case 'sum':
      // A missing addend makes the sum NULL, so the entity is excluded.
      return `(${metric.keys.map(k => number(column(k))).join(' + ')}) * ${scale}`;
    case 'none':
      return 'CAST(NULL AS DOUBLE)';
  }
}

/**
 * One statement returning a row per label (`label`, `value`) and one more with
 * `label` NULL whose `excluded` is the count of entities left out.
 * `populationWhere` filters `entities e`, as buildWhereFromTree writes it.
 */
export function buildSeriesSql(
  query: SeriesQuery,
  populationWhere: string,
  populationParams: SqlParam[]
): { sql: string; params: SqlParam[] } {
  if (!Number.isFinite(query.scale)) throw new Error(`Invalid series scale: ${query.scale}`);
  const keys = [...new Set([...groupKeys(query.group), ...metricKeys(query.metric)])];
  const column = (key: string) => `k${keys.indexOf(key)}`;

  const pivot =
    keys.length === 0
      ? 'SELECT id FROM population'
      : `SELECT p.id, ${keys.map((_, i) => `max(m.value) FILTER (WHERE m.key = ?) AS k${i}`).join(', ')}
         FROM population p
         LEFT JOIN entity_metadata m
           ON m.entity_id = p.id AND m.key IN (${keys.map(() => '?').join(', ')})
         GROUP BY p.id`;

  const sql = `
    WITH population AS (SELECT e.id FROM entities e ${populationWhere}),
    pivoted AS (${pivot}),
    per_entity AS MATERIALIZED (
      SELECT ${labelSql(query.group, column)} AS label,
             ${metricSql(query.metric, column, query.scale)} AS v
      FROM pivoted
    )
    SELECT label, ${aggregateSql(query.aggregation)} AS value, NULL AS excluded
    FROM per_entity WHERE label IS NOT NULL AND v IS NOT NULL GROUP BY label
    UNION ALL
    SELECT NULL, NULL, count(*) FROM per_entity WHERE label IS NULL OR v IS NULL`;

  // Placeholders bind in textual order: the population's, then the pivot's.
  return { sql, params: [...populationParams, ...keys, ...keys] };
}
