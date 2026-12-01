import { z } from 'zod';

// The periods a date range can cover; src/domain/dateRange.ts turns one into dates.
export const DateRangePeriodSchema = z.enum(['all', 'week', 'month', 'quarter', 'year', 'custom']);
export type DateRangePeriod = z.infer<typeof DateRangePeriodSchema>;
