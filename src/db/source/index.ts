import type { DuckdbSourceAdapter } from './duckdb';
import { createEntityRepository } from '../entityRepository';
import type { EntityRepository } from '../entityRepository';
import { createLineageRepository } from '../lineageRepository';
import type { LineageRepository } from '../lineageRepository';

let _adapter: DuckdbSourceAdapter | null = null;

export function initSourceAdapter(adapter: DuckdbSourceAdapter): void {
  _adapter = adapter;
}

export function getSourceAdapter(): DuckdbSourceAdapter {
  if (!_adapter) {
    throw new Error('Source adapter not initialized. Call initSourceAdapter() at startup.');
  }
  return _adapter;
}

export function getEntityRepo(): EntityRepository {
  return createEntityRepository(getSourceAdapter());
}

/** Lineage over the source tables. */
export function getLineageRepo(): LineageRepository {
  const adapter = getSourceAdapter();
  return createLineageRepository(adapter, adapter.listLineageTables(), adapter.listColumnMaps());
}
