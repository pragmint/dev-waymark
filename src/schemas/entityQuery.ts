import { z } from 'zod';
import { DateRangePeriodSchema } from './dateRangePeriod';
import { MetadataValueTypeSchema } from './entity';
import { FilterTreeSchema } from './filterTree';
import {
  AggregationFunctionSchema,
  DurationUnitSchema,
  MeasureTransformSchema,
  TimeBucketSchema,
} from './visualization';

// DRAFT, not wired up yet. One serializable question over entities, which every way of asking
// compiles to: the entity page's filters, a visualization template's slots, and an agent's tool
// call. The pipeline writes facts (entities and their metadata); every "how many / how much,
// sliced which way" is an EntityQuery, so there is one place it is answered.
//
// A template stays a preset: it fills an EntityQuery from its slots and picks a chart for the
// result. For example `category_comparison` is one `field` dimension and one `aggregate` measure,
// and `field_trend` is one `time` dimension and one `aggregate` measure per numeric field.

// ── What a question is ────────────────────────────────────────────────────────

/** A metadata key, or one of an entity's own columns, `name` and `created_at`. */
export const QueryFieldSchema = z.string().min(1);
export type QueryField = z.infer<typeof QueryFieldSchema>;

/** What rows are grouped by: a field's values, or a date field cut into time buckets. */
export const DimensionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('field'), field: QueryFieldSchema }),
  z.object({ kind: z.literal('time'), field: QueryFieldSchema, bucket: TimeBucketSchema }),
]);
export type Dimension = z.infer<typeof DimensionSchema>;

const ValueAggregationSchema = AggregationFunctionSchema.exclude(['count']);

/** What is computed for each group. */
export const MeasureSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count') }),
  z.object({
    kind: z.literal('aggregate'),
    field: QueryFieldSchema,
    fn: ValueAggregationSchema,
  }),
  // The time between two date fields of each entity, then aggregated.
  z.object({
    kind: z.literal('duration'),
    startField: QueryFieldSchema,
    endField: QueryFieldSchema,
    unit: DurationUnitSchema,
    fn: ValueAggregationSchema,
  }),
]);
export type Measure = z.infer<typeof MeasureSchema>;

export const LabeledMeasureSchema = z.object({
  measure: MeasureSchema,
  label: z.string().min(1).optional(),
  transform: MeasureTransformSchema.optional(),
});
export type LabeledMeasure = z.infer<typeof LabeledMeasureSchema>;

/** Which entities count, by one of their date fields, through the shared dateRange.ts logic. */
export const QueryDateRangeSchema = z.object({
  field: QueryFieldSchema.default('created_at'),
  period: DateRangePeriodSchema.default('all'),
  offset: z.number().int().default(0),
  customStart: z.iso.date().nullable().default(null),
  customEnd: z.iso.date().nullable().default(null),
});
export type QueryDateRange = z.infer<typeof QueryDateRangeSchema>;

export const EntityQuerySchema = z.object({
  entityType: z.string().min(1),
  filter: FilterTreeSchema.optional(),
  dateRange: QueryDateRangeSchema.default({
    field: 'created_at',
    period: 'all',
    offset: 0,
    customStart: null,
    customEnd: null,
  }),
  // No dimensions is one row over every matching entity. Two is a breakdown of a breakdown,
  // such as median lead time per month, one series per issue type.
  groupBy: z.array(DimensionSchema).max(2).default([]),
  measures: z.array(LabeledMeasureSchema).min(1),
  sort: z
    .object({
      // A column of the result, by its index in groupBy followed by measures.
      column: z.number().int().min(0),
      direction: z.enum(['asc', 'desc']),
    })
    .optional(),
  limit: z.number().int().positive().max(10_000).optional(),
});
export type EntityQuery = z.infer<typeof EntityQuerySchema>;

// ── What comes back ───────────────────────────────────────────────────────────

export const ResultColumnSchema = z.object({
  role: z.enum(['dimension', 'measure']),
  label: z.string(),
  valueType: MetadataValueTypeSchema,
  unitLabel: z.string().optional(),
});
export type ResultColumn = z.infer<typeof ResultColumnSchema>;

export const ResultRowSchema = z.object({
  values: z.array(z.union([z.string(), z.number(), z.null()])),
  /** How many entities the row's numbers are computed from. */
  entityCount: z.number().int().min(0),
  /** The query's filter narrowed to this row's dimension values: open it to see the entities
   * behind the numbers, and from each one, its lineage back to raw records. */
  drillDown: FilterTreeSchema,
});
export type ResultRow = z.infer<typeof ResultRowSchema>;

export const EntityQueryResultSchema = z.object({
  query: EntityQuerySchema,
  columns: z.array(ResultColumnSchema),
  rows: z.array(ResultRowSchema),
  /** The date range resolved to absolute ISO dates, so a reader knows exactly what "this
   * quarter" meant when the query ran; null where unbounded. */
  resolvedRange: z.object({ start: z.string().nullable(), end: z.string().nullable() }),
  /** The pipeline snapshot the answer was computed from. */
  snapshotId: z.string().nullable(),
});
export type EntityQueryResult = z.infer<typeof EntityQueryResultSchema>;

// ── What can be asked (for an agent deciding what to query) ───────────────────

export const FieldDescriptionSchema = z.object({
  key: QueryFieldSchema,
  valueType: MetadataValueTypeSchema,
  /** The share of entities of the type that have a value, 0 to 1. */
  coverage: z.number().min(0).max(1),
  distinctCount: z.number().int().min(0),
  /** A few values, most common first, for a string field. */
  sampleValues: z.array(z.string()).optional(),
  /** The pipeline job that wrote the field, from lineage. */
  writtenBy: z.string().optional(),
});
export type FieldDescription = z.infer<typeof FieldDescriptionSchema>;

export const EntityTypeDescriptionSchema = z.object({
  entityType: z.string(),
  entityCount: z.number().int().min(0),
  fields: z.array(FieldDescriptionSchema),
});
export type EntityTypeDescription = z.infer<typeof EntityTypeDescriptionSchema>;
