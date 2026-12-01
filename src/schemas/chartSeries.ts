import { z } from 'zod';
import { AggregationFunctionSchema, TimeBucketSchema } from './visualization';

// What a chart's main series asks of the source: how entities group into labels, which value
// each contributes, and how a group's values combine. Field names are slots from the
// visualization config, never fixed ones.

export const SeriesGroupSchema = z.discriminatedUnion('kind', [
  // Label = the bucket of a date field, e.g. "Week of 2024-01-08".
  z.object({ kind: z.literal('timeBucket'), key: z.string(), bucket: TimeBucketSchema }),
  // Label = a field's value as is.
  z.object({ kind: z.literal('category'), key: z.string() }),
  // No grouping configured: every entity is excluded.
  z.object({ kind: z.literal('none') }),
]);
export type SeriesGroup = z.infer<typeof SeriesGroupSchema>;

export const SeriesMetricSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count') }),
  z.object({ kind: z.literal('number'), key: z.string() }),
  // Seconds from one date field to another.
  z.object({ kind: z.literal('duration'), startKey: z.string(), endKey: z.string() }),
  z.object({ kind: z.literal('sum'), keys: z.array(z.string()).min(1) }),
  // No value configured for a non-count aggregation: every entity is excluded.
  z.object({ kind: z.literal('none') }),
]);
export type SeriesMetric = z.infer<typeof SeriesMetricSchema>;

export const SeriesQuerySchema = z.object({
  group: SeriesGroupSchema,
  metric: SeriesMetricSchema,
  aggregation: AggregationFunctionSchema,
  // Multiplies each entity's value before aggregating: unit conversion and measure transform
  // folded into one positive factor.
  scale: z.number().positive(),
});
export type SeriesQuery = z.infer<typeof SeriesQuerySchema>;

export const GroupedSeriesSchema = z.object({
  // One aggregated value per label that has at least one entity, in no particular order.
  groups: z.array(z.object({ label: z.string(), value: z.number() })),
  // Entities with no label or no value, left out of every group.
  excludedCount: z.number(),
});
export type GroupedSeries = z.infer<typeof GroupedSeriesSchema>;
