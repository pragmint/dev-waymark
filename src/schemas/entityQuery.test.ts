import { describe, expect, it } from 'bun:test';
import { EntityQuerySchema } from './entityQuery';

// The questions the pipeline's removed lead time rollup jobs answered, asked as queries
// over tickets' lead_time_hours instead, so they hold for any date range and filter.
describe('EntityQuerySchema', () => {
  it('asks for median lead time by issue type', () => {
    const query = EntityQuerySchema.parse({
      entityType: 'ticket',
      dateRange: { field: 'last_merged_at', period: 'quarter' },
      groupBy: [{ kind: 'field', field: 'issue_type' }],
      measures: [
        { measure: { kind: 'count' }, label: 'Tickets' },
        { measure: { kind: 'aggregate', field: 'lead_time_hours', fn: 'median' } },
      ],
    });
    expect(query.dateRange).toEqual({
      field: 'last_merged_at',
      period: 'quarter',
      offset: 0,
      customStart: null,
      customEnd: null,
    });
  });

  it('asks for it per month too, as a breakdown of a breakdown', () => {
    const query = EntityQuerySchema.parse({
      entityType: 'ticket',
      groupBy: [
        { kind: 'time', field: 'last_merged_at', bucket: 'month' },
        { kind: 'field', field: 'issue_type' },
      ],
      measures: [{ measure: { kind: 'aggregate', field: 'lead_time_hours', fn: 'median' } }],
    });
    expect(query.dateRange.period).toBe('all');
    expect(query.groupBy).toHaveLength(2);
  });

  it('refuses a question with no measure', () => {
    expect(EntityQuerySchema.safeParse({ entityType: 'ticket', measures: [] }).success).toBe(false);
  });

  it('refuses count as a value aggregation, since count is its own measure', () => {
    const measure = { kind: 'aggregate', field: 'lead_time_hours', fn: 'count' };
    const query = { entityType: 'ticket', measures: [{ measure }] };
    expect(EntityQuerySchema.safeParse(query).success).toBe(false);
  });
});
