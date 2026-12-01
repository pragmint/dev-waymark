/**
 * SourceDataAdapter — read-only access to the source tables: a pipeline snapshot
 * (pipeline/CONTRACT.md). Dev Waymark never writes to the source.
 */

export type SqlParam = string | number | null;

export type InListFragment = { sql: string; params: SqlParam[] };

export interface SourceDataAdapter {
  /** Run a SELECT with `?` positional placeholders and return all matching rows. */
  query<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;

  /**
   * Membership test for an id list as a SINGLE bound parameter. Id lists on the
   * attach-metadata path span whole filtered populations, too many for a
   * placeholder per id.
   */
  inList(column: string, ids: number[]): InListFragment;

  /** Verify the adapter can read the source tables. */
  validateConnection(): Promise<void>;

  /** Release any held connections/resources. */
  close(): Promise<void>;

  /** Tables that follow the pipeline's row-lineage contract, raw ones named `raw.<table>`. */
  listLineageTables(): string[];

  /**
   * Each lineage table's column map (pipeline/CONTRACT.md, "Column lineage") as JSON text,
   * for the tables that carry one.
   */
  listColumnMaps(): Record<string, string>;
}
