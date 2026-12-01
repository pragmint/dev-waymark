import { afterEach, describe, expect, it, beforeEach } from 'bun:test';
import type { DuckdbSourceAdapter } from './source/duckdb';
import { createTestSource } from './source/testSource';
import type { TestRows } from './source/testSource';
import { createEntityRepository } from './entityRepository';
import { emptyTree, makeGroup, makeLeaf } from '../schemas/filterTree';
import type { Entity, Metadata } from '../schemas/entity';
import type { SqlParam } from './source/adapter';

// Each test adds its entities, then opens them as a DuckDB source (testSource.ts) to query.

const makeEntity = (overrides: Partial<Entity> = {}): Entity => ({
  id: 1,
  name: 'ENG-1',
  type: '',
  created_at: '',
  ...overrides,
});

const makeMetadata = (entityId: number, overrides: Partial<Metadata> = {}): Metadata => ({
  entity_id: entityId,
  key: 'status',
  value: 'open',
  value_type: 'string',
  created_at: '',
  updated_at: '',
  ...overrides,
});

describe('entityRepository', () => {
  let rows: TestRows;
  let adapter: DuckdbSourceAdapter | undefined;
  let repo: ReturnType<typeof createEntityRepository>;

  beforeEach(() => {
    rows = { entities: [], metadata: [] };
    adapter = undefined;
  });

  afterEach(async () => {
    await adapter?.close();
  });

  function add(entity: Entity, metadata: Metadata[]): void {
    rows.entities.push(entity);
    rows.metadata.push(...metadata);
  }

  /** Open what the test added as the source `repo` reads. */
  async function open(): Promise<DuckdbSourceAdapter> {
    adapter = await createTestSource(rows);
    repo = createEntityRepository(adapter);
    return adapter;
  }

  it('retrieves an entity by id', async () => {
    add(makeEntity(), []);
    await open();
    const result = await repo.get(1);
    expect(result).not.toBeNull();
    expect(result?.name).toBe('ENG-1');
    expect(result?.metadata).toHaveLength(0);
  });

  it('retrieves an entity with metadata', async () => {
    add(makeEntity(), [makeMetadata(1)]);
    await open();
    const result = await repo.get(1);
    expect(result?.metadata).toHaveLength(1);
    expect(result?.metadata[0].key).toBe('status');
    expect(result?.metadata[0].value).toBe('open');
  });

  it('returns null for unknown id', async () => {
    await open();
    expect(await repo.get(999)).toBeNull();
  });

  it('lists all entities', async () => {
    add(makeEntity({ id: 1, name: 'A-1' }), []);
    add(makeEntity({ id: 2, name: 'B-1' }), []);
    await open();
    expect(await repo.list(emptyTree())).toHaveLength(2);
  });

  it('list includes metadata for each entity', async () => {
    add(makeEntity(), [makeMetadata(1)]);
    await open();
    const results = await repo.list(emptyTree());
    expect(results[0].metadata).toHaveLength(1);
    expect(results[0].metadata[0].key).toBe('status');
  });

  it('list with keys option only returns metadata for the requested keys', async () => {
    add(makeEntity(), [
      makeMetadata(1, { key: 'status', value: 'open' }),
      makeMetadata(1, { key: 'priority', value: 'High' }),
      makeMetadata(1, { key: 'assignee', value: 'dev-1' }),
    ]);
    await open();
    const results = await repo.list(emptyTree(), { keys: ['priority'] });
    expect(results[0].metadata).toHaveLength(1);
    expect(results[0].metadata[0].key).toBe('priority');
  });

  it('list with empty keys array behaves like no keys filter (returns everything)', async () => {
    add(makeEntity(), [
      makeMetadata(1, { key: 'status', value: 'open' }),
      makeMetadata(1, { key: 'priority', value: 'High' }),
    ]);
    await open();
    const results = await repo.list(emptyTree(), { keys: [] });
    expect(results[0].metadata).toHaveLength(2);
  });

  it('list with limit returns the first page ordered by id desc', async () => {
    add(makeEntity({ id: 1, name: 'A-1' }), []);
    add(makeEntity({ id: 2, name: 'B-1' }), []);
    add(makeEntity({ id: 3, name: 'C-1' }), []);
    await open();
    const results = await repo.list(emptyTree(), { limit: 2 });
    expect(results.map(e => e.name)).toEqual(['C-1', 'B-1']);
  });

  it('list with afterId continues the keyset walk from the given id', async () => {
    add(makeEntity({ id: 1, name: 'A-1' }), []);
    add(makeEntity({ id: 2, name: 'B-1' }), []);
    add(makeEntity({ id: 3, name: 'C-1' }), []);
    await open();
    const results = await repo.list(emptyTree(), { limit: 2, afterId: 3 });
    expect(results.map(e => e.name)).toEqual(['B-1', 'A-1']);
  });

  it('count returns the total matching rows regardless of limit', async () => {
    add(makeEntity({ id: 1, name: 'A-1' }), []);
    add(makeEntity({ id: 2, name: 'B-1' }), []);
    await open();
    expect(await repo.count(emptyTree())).toBe(2);
  });

  it('count respects the filter tree', async () => {
    add(makeEntity({ id: 1, type: 'jira_ticket' }), []);
    add(makeEntity({ id: 2, type: 'github_pr' }), []);
    const tree = makeGroup('AND', [makeLeaf('entity_type', 'eq', 'jira_ticket')]);
    await open();
    expect(await repo.count(tree)).toBe(1);
  });

  it('filters entities by metadata eq', async () => {
    add(makeEntity({ id: 1, name: 'J-1' }), [
      makeMetadata(1, { key: 'ticket_type', value: 'Story' }),
    ]);
    add(makeEntity({ id: 2, name: 'L-1' }), [
      makeMetadata(2, { key: 'ticket_type', value: 'Bug' }),
    ]);
    await open();
    const results = await repo.list(makeGroup('AND', [makeLeaf('ticket_type', 'eq', 'Story')]));
    expect(results).toHaveLength(1);
    expect(results[0].metadata.find(m => m.key === 'ticket_type')?.value).toBe('Story');
  });

  it('filters entities by metadata contains', async () => {
    add(makeEntity({ id: 1, name: 'J-1' }), [
      makeMetadata(1, { key: 'description', value: 'bartle-bee' }),
    ]);
    add(makeEntity({ id: 2, name: 'J-2' }), [
      makeMetadata(2, { key: 'description', value: 'other' }),
    ]);
    await open();
    const results = await repo.list(
      makeGroup('AND', [makeLeaf('description', 'contains', 'bartle')])
    );
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(1);
  });

  it('filters entities by numeric metadata gte', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, { key: 'total-wip', value: '40', value_type: 'number' }),
    ]);
    add(makeEntity({ id: 2, name: 'B' }), [
      makeMetadata(2, { key: 'total-wip', value: '20', value_type: 'number' }),
    ]);
    await open();
    const results = await repo.list(makeGroup('AND', [makeLeaf('total-wip', 'gte', '30')]));
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(1);
  });

  it('filters entities by numeric metadata lte', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, { key: 'total-wip', value: '40', value_type: 'number' }),
    ]);
    add(makeEntity({ id: 2, name: 'B' }), [
      makeMetadata(2, { key: 'total-wip', value: '20', value_type: 'number' }),
    ]);
    await open();
    const results = await repo.list(makeGroup('AND', [makeLeaf('total-wip', 'lte', '25')]));
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(2);
  });

  it('treats an empty-value date filter as IS NULL on metadata', async () => {
    // Entity 1 has a value, entity 2 has the key with an explicit null,
    // entity 3 has no row for the key at all. Only 2 and 3 should match.
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, { key: 'started-date', value: '2026-02-11', value_type: 'date' }),
    ]);
    add(makeEntity({ id: 2, name: 'B' }), [
      makeMetadata(2, { key: 'started-date', value: null, value_type: 'date' }),
    ]);
    add(makeEntity({ id: 3, name: 'C' }), []);
    await open();
    const results = await repo.list(makeGroup('AND', [makeLeaf('started-date', 'gte', '')]));
    const ids = results.map(r => r.id).sort();
    expect(ids).toEqual([2, 3]);
  });

  it('filters entities by date metadata range', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, {
        key: 'started-date',
        value: '2026-02-11T16:42:13Z',
        value_type: 'date',
      }),
    ]);
    add(makeEntity({ id: 2, name: 'C' }), [
      makeMetadata(2, {
        key: 'started-date',
        value: '2026-02-12T16:42:13Z',
        value_type: 'date',
      }),
    ]);
    await open();
    const results = await repo.list(
      makeGroup('AND', [
        makeLeaf('started-date', 'gte', '2026-02-09T00:00:00Z'),
        makeLeaf('started-date', 'lte', '2026-02-11T23:59:59Z'),
      ])
    );
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(1);
  });

  it('filters entities by multi-value eq (IN clause)', async () => {
    add(makeEntity({ id: 1, name: 'J-1' }), [
      makeMetadata(1, { key: 'ticket_type', value: 'Story' }),
    ]);
    add(makeEntity({ id: 2, name: 'L-1' }), [
      makeMetadata(2, { key: 'ticket_type', value: 'Bug' }),
    ]);
    add(makeEntity({ id: 3, name: 'G-1' }), [
      makeMetadata(3, { key: 'ticket_type', value: 'Task' }),
    ]);
    await open();
    const results = await repo.list(
      makeGroup('AND', [makeLeaf('ticket_type', 'eq', ['Story', 'Bug'])])
    );
    expect(results).toHaveLength(2);
    const types = results.map(r => r.metadata.find(m => m.key === 'ticket_type')?.value).sort();
    expect(types).toEqual(['Bug', 'Story']);
  });

  it('combines filters with OR at a group', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, { key: 'owner', value: 'Dave' }),
      makeMetadata(1, { key: 'priority', value: 'low' }),
    ]);
    add(makeEntity({ id: 2, name: 'B' }), [
      makeMetadata(2, { key: 'owner', value: 'Sam' }),
      makeMetadata(2, { key: 'priority', value: 'high' }),
    ]);
    add(makeEntity({ id: 3, name: 'C' }), [
      makeMetadata(3, { key: 'owner', value: 'Alex' }),
      makeMetadata(3, { key: 'priority', value: 'low' }),
    ]);
    const tree = makeGroup('OR', [
      makeLeaf('owner', 'eq', 'Dave'),
      makeLeaf('priority', 'eq', 'high'),
    ]);
    await open();
    const results = await repo.list(tree);
    expect(results.map(r => r.id).sort()).toEqual([1, 2]);
  });

  it('combines AND with nested OR groups', async () => {
    add(makeEntity({ id: 1, name: 'A', type: 'svc' }), [
      makeMetadata(1, { key: 'owner', value: 'Dave' }),
    ]);
    add(makeEntity({ id: 2, name: 'B', type: 'svc' }), [
      makeMetadata(2, { key: 'owner', value: 'Sam' }),
    ]);
    add(makeEntity({ id: 3, name: 'C', type: 'lib' }), [
      makeMetadata(3, { key: 'owner', value: 'Dave' }),
    ]);
    const tree = makeGroup('AND', [
      makeLeaf('entity_type', 'eq', 'svc'),
      makeGroup('OR', [makeLeaf('owner', 'eq', 'Dave'), makeLeaf('owner', 'eq', 'Sam')]),
    ]);
    await open();
    const results = await repo.list(tree);
    expect(results.map(r => r.id).sort()).toEqual([1, 2]);
  });

  it('NOT excludes matching entities', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [makeMetadata(1, { key: 'owner', value: 'Dave' })]);
    add(makeEntity({ id: 2, name: 'B' }), [makeMetadata(2, { key: 'owner', value: 'Sam' })]);
    const tree = makeGroup('AND', [makeGroup('NOT', [makeLeaf('owner', 'eq', 'Dave')])]);
    await open();
    const results = await repo.list(tree);
    expect(results.map(r => r.id)).toEqual([2]);
  });

  it('NOT around a nested group inverts the group result', async () => {
    add(makeEntity({ id: 1, name: 'A' }), [
      makeMetadata(1, { key: 'owner', value: 'Dave' }),
      makeMetadata(1, { key: 'priority', value: 'low' }),
    ]);
    add(makeEntity({ id: 2, name: 'B' }), [
      makeMetadata(2, { key: 'owner', value: 'Sam' }),
      makeMetadata(2, { key: 'priority', value: 'high' }),
    ]);
    add(makeEntity({ id: 3, name: 'C' }), [
      makeMetadata(3, { key: 'owner', value: 'Alex' }),
      makeMetadata(3, { key: 'priority', value: 'low' }),
    ]);
    // NOT(owner = Dave OR priority = high) → keeps only C.
    const tree = makeGroup('AND', [
      makeGroup('NOT', [
        makeGroup('OR', [makeLeaf('owner', 'eq', 'Dave'), makeLeaf('priority', 'eq', 'high')]),
      ]),
    ]);
    await open();
    const results = await repo.list(tree);
    expect(results.map(r => r.id)).toEqual([3]);
  });

  describe('listPaged', () => {
    it('returns one page of entities and the total count', async () => {
      for (let id = 1; id <= 10; id++) {
        add(makeEntity({ id, name: `E-${id}`, type: 'jira_ticket' }), []);
        await open();
      }
      const result = await repo.listPaged(emptyTree(), { limit: 3, offset: 0 });
      expect(result.total).toBe(10);
      expect(result.pageEntities).toHaveLength(3);
      // Default ordering is id DESC, so page 1 should contain ids 10, 9, 8.
      expect(result.pageEntities.map(e => e.id)).toEqual([10, 9, 8]);
    });

    it('respects offset for subsequent pages', async () => {
      for (let id = 1; id <= 10; id++) {
        add(makeEntity({ id, name: `E-${id}`, type: 'jira_ticket' }), []);
        await open();
      }
      const result = await repo.listPaged(emptyTree(), { limit: 3, offset: 3 });
      expect(result.pageEntities.map(e => e.id)).toEqual([7, 6, 5]);
    });

    it('returns empty page beyond end without error', async () => {
      for (let id = 1; id <= 3; id++) {
        add(makeEntity({ id, name: `E-${id}` }), []);
        await open();
      }
      const result = await repo.listPaged(emptyTree(), { limit: 10, offset: 50 });
      expect(result.pageEntities).toHaveLength(0);
      expect(result.total).toBe(3);
    });

    it('applies the filter tree to both the page and the total', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'jira_ticket' }), [
        makeMetadata(1, { key: 'ticket_type', value: 'Story' }),
      ]);
      add(makeEntity({ id: 2, name: 'B', type: 'jira_ticket' }), [
        makeMetadata(2, { key: 'ticket_type', value: 'Story' }),
      ]);
      add(makeEntity({ id: 3, name: 'C', type: 'jira_ticket' }), [
        makeMetadata(3, { key: 'ticket_type', value: 'Bug' }),
      ]);
      await open();
      const result = await repo.listPaged(
        makeGroup('AND', [makeLeaf('ticket_type', 'eq', 'Story')]),
        { limit: 1, offset: 0 }
      );
      expect(result.pageEntities).toHaveLength(1);
      expect(result.total).toBe(2);
    });
  });

  describe('listEntityTypes', () => {
    it('returns distinct types sorted, excluding blank', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), []);
      add(makeEntity({ id: 2, name: 'B', type: 'repo' }), []);
      add(makeEntity({ id: 3, name: 'C', type: 'ticket' }), []);
      add(makeEntity({ id: 4, name: 'D', type: '' }), []);
      await open();
      expect(await repo.listEntityTypes()).toEqual(['repo', 'ticket']);
    });

    it('returns empty for an empty table', async () => {
      await open();
      expect(await repo.listEntityTypes()).toEqual([]);
    });
  });

  describe('listMetadataKeys', () => {
    it('returns every key for the type, including keys whose values are all null', async () => {
      // last_ready_at exists on the type but is null on entity 1 and absent on
      // entity 2. It must still be reported so its column survives even when
      // every row in view is null for it.
      add(makeEntity({ id: 1, name: 'A', type: 'github_pr' }), [
        makeMetadata(1, { key: 'creator', value: 'dave', value_type: 'string' }),
        makeMetadata(1, { key: 'last_ready_at', value: null, value_type: 'date' }),
      ]);
      add(makeEntity({ id: 2, name: 'B', type: 'github_pr' }), [
        makeMetadata(2, { key: 'creator', value: 'sam', value_type: 'string' }),
      ]);
      await open();
      expect(await repo.listMetadataKeys('github_pr')).toEqual(['creator', 'last_ready_at']);
    });

    it('is scoped to the type — keys from other types are excluded', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'github_pr' }), [
        makeMetadata(1, { key: 'creator', value: 'dave', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 2, name: 'B', type: 'jira_ticket' }), [
        makeMetadata(2, { key: 'assignee', value: 'sam', value_type: 'string' }),
      ]);
      await open();
      expect(await repo.listMetadataKeys('github_pr')).toEqual(['creator']);
    });

    it('returns distinct keys even when many entities share them', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'github_pr' }), [
        makeMetadata(1, { key: 'creator', value: 'dave', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 2, name: 'B', type: 'github_pr' }), [
        makeMetadata(2, { key: 'creator', value: 'sam', value_type: 'string' }),
      ]);
      await open();
      expect(await repo.listMetadataKeys('github_pr')).toEqual(['creator']);
    });

    it('returns empty for a type with no entities', async () => {
      await open();
      expect(await repo.listMetadataKeys('nonexistent')).toEqual([]);
    });
  });

  describe('getAvailableFilters', () => {
    it('returns all metadata keys when no filters active', async () => {
      add(makeEntity({ id: 1, name: 'A' }), [
        makeMetadata(1, { key: 'ticket_type', value: 'Story', value_type: 'string' }),
        makeMetadata(1, { key: 'total-wip', value: '40', value_type: 'number' }),
      ]);
      add(makeEntity({ id: 2, name: 'B' }), [
        makeMetadata(2, { key: 'ticket_type', value: 'Bug', value_type: 'string' }),
        makeMetadata(2, { key: 'description', value: 'foo', value_type: 'string' }),
      ]);
      await open();
      const available = await repo.getAvailableFilters(emptyTree());
      const keys = available.map(f => f.key).sort();
      expect(keys).toContain('ticket_type');
      expect(keys).toContain('total-wip');
      expect(keys).toContain('description');
    });

    it('returns only keys from matched entities after filtering', async () => {
      add(makeEntity({ id: 1, name: 'A' }), [
        makeMetadata(1, {
          key: 'started-date',
          value: '2026-02-11T00:00:00Z',
          value_type: 'date',
        }),
        makeMetadata(1, { key: 'description', value: 'bartle-bee', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 2, name: 'B' }), [
        makeMetadata(2, { key: 'total-wip', value: '40', value_type: 'number' }),
        makeMetadata(2, { key: 'description', value: 'bartledoo', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 3, name: 'C' }), [
        makeMetadata(3, {
          key: 'started-date',
          value: '2026-02-12T00:00:00Z',
          value_type: 'date',
        }),
        makeMetadata(3, { key: 'total-wip', value: '20', value_type: 'number' }),
      ]);
      await open();

      const available = await repo.getAvailableFilters(
        makeGroup('AND', [
          makeLeaf('started-date', 'gte', '2026-02-09T00:00:00Z'),
          makeLeaf('started-date', 'lte', '2026-02-11T23:59:59Z'),
        ])
      );

      const keys = available.map(f => f.key);
      expect(keys).toContain('started-date');
      expect(keys).toContain('description');
      expect(keys).not.toContain('total-wip');
    });

    it('returns only keys from entities matched by contains filter', async () => {
      add(makeEntity({ id: 1, name: 'A' }), [
        makeMetadata(1, { key: 'description', value: 'bartle-bee', value_type: 'string' }),
        makeMetadata(1, { key: 'tag', value: 'alpha', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 2, name: 'B' }), [
        makeMetadata(2, { key: 'description', value: 'unrelated', value_type: 'string' }),
        makeMetadata(2, { key: 'priority', value: 'high', value_type: 'string' }),
      ]);
      await open();

      const available = await repo.getAvailableFilters(
        makeGroup('AND', [makeLeaf('description', 'contains', 'bartle')])
      );

      const keys = available.map(f => f.key);
      expect(keys).toContain('description');
      expect(keys).toContain('tag');
      expect(keys).not.toContain('priority');
    });

    it('populates distinctValues for string keys with ≤20 values', async () => {
      add(makeEntity({ id: 1, name: 'J-1' }), [
        makeMetadata(1, { key: 'ticket_type', value: 'Story', value_type: 'string' }),
      ]);
      add(makeEntity({ id: 2, name: 'L-1' }), [
        makeMetadata(2, { key: 'ticket_type', value: 'Bug', value_type: 'string' }),
      ]);
      await open();
      const available = await repo.getAvailableFilters(emptyTree());
      const typeFilter = available.find(f => f.key === 'ticket_type');
      expect(typeFilter?.distinctValues).toEqual(['Bug', 'Story']);
    });

    it('withholds distinctValues when a key has >20 values', async () => {
      for (let i = 1; i <= 21; i++) {
        add(makeEntity({ id: i, name: `E-${i}` }), [
          makeMetadata(i, {
            key: 'tag',
            value: `tag-${String(i).padStart(2, '0')}`,
            value_type: 'string',
          }),
        ]);
      }
      await open();
      const available = await repo.getAvailableFilters(emptyTree());
      const tagFilter = available.find(f => f.key === 'tag');
      expect(tagFilter).toBeDefined();
      expect(tagFilter?.distinctValues).toBeUndefined();
    });

    it('returns every distinct value when allDistinctValues is set', async () => {
      for (let i = 1; i <= 25; i++) {
        add(makeEntity({ id: i, name: `E-${i}` }), [
          makeMetadata(i, {
            key: 'tag',
            value: `tag-${String(i).padStart(2, '0')}`,
            value_type: 'string',
          }),
        ]);
      }
      await open();
      const available = await repo.getAvailableFilters(emptyTree(), { allDistinctValues: true });
      const tagFilter = available.find(f => f.key === 'tag');
      expect(tagFilter?.distinctValues).toHaveLength(25);
    });

    it('sets correct value_type for each key', async () => {
      add(makeEntity({ id: 1, name: 'X' }), [
        makeMetadata(1, { key: 'num-field', value: '42', value_type: 'number' }),
        makeMetadata(1, { key: 'date-field', value: '2026-01-01', value_type: 'date' }),
        makeMetadata(1, { key: 'bool-field', value: 'true', value_type: 'boolean' }),
      ]);
      await open();
      const available = await repo.getAvailableFilters(emptyTree());
      expect(available.find(f => f.key === 'num-field')?.value_type).toBe('number');
      expect(available.find(f => f.key === 'date-field')?.value_type).toBe('date');
      expect(available.find(f => f.key === 'bool-field')?.value_type).toBe('boolean');
    });

    it('returns [] when the population is empty', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), [
        makeMetadata(1, { key: 'status', value: 'open' }),
      ]);
      await open();
      const available = await repo.getAvailableFilters(
        makeGroup('AND', [makeLeaf('status', 'eq', 'nonexistent')])
      );
      expect(available).toEqual([]);
    });
  });

  describe('getAvailableFilters / listMetadataKeys caching', () => {
    // Spies on every SQL statement adapter.query issues. Filtering on
    // 'str_ranked' (only present in getAvailableFilters' main aggregate query)
    // isolates "did the expensive query actually run" from the cheap
    // presence-check / entity-field queries that also go through adapter.query.
    function spyOnQueries(target: DuckdbSourceAdapter): { sqlStatements: string[] } {
      const original = target.query.bind(target);
      const sqlStatements: string[] = [];
      target.query = (async <T extends Record<string, unknown>>(
        sql: string,
        params: SqlParam[] = []
      ): Promise<T[]> => {
        sqlStatements.push(sql);
        return original<T>(sql, params);
      }) as typeof target.query;
      return { sqlStatements };
    }

    it('reuses a cached result for an equivalent tree even though its node ids differ', async () => {
      // FilterTree ids are random per node (see nextNodeId) — every decode of
      // the same URL produces fresh ids. Two independently-built trees with
      // identical filter content must still hit the same cache entry.
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), [
        makeMetadata(1, { key: 'priority', value: 'high', value_type: 'string' }),
      ]);
      const treeA = makeGroup('AND', [makeLeaf('priority', 'eq', 'high')]);
      const treeB = makeGroup('AND', [makeLeaf('priority', 'eq', 'high')]);
      expect(treeA.id).not.toBe(treeB.id);
      expect((treeA.children[0] as { id: string }).id).not.toBe(
        (treeB.children[0] as { id: string }).id
      );
      const source = await open();
      const { sqlStatements } = spyOnQueries(source);
      const first = await repo.getAvailableFilters(treeA);
      const runsAfterFirst = sqlStatements.filter(s => s.includes('str_ranked')).length;
      expect(runsAfterFirst).toBe(1);

      const second = await repo.getAvailableFilters(treeB);
      expect(sqlStatements.filter(s => s.includes('str_ranked')).length).toBe(1);
      expect(second).toEqual(first);
    });

    it('keeps allDistinctValues=true and =false as separate cache entries', async () => {
      for (let i = 1; i <= 25; i++) {
        add(makeEntity({ id: i, name: `E-${i}` }), [
          makeMetadata(i, { key: 'tag', value: `tag-${i}`, value_type: 'string' }),
        ]);
      }
      await open();
      const capped = await repo.getAvailableFilters(emptyTree());
      const uncapped = await repo.getAvailableFilters(emptyTree(), { allDistinctValues: true });
      expect(capped.find(f => f.key === 'tag')?.distinctValues).toBeUndefined();
      expect(uncapped.find(f => f.key === 'tag')?.distinctValues).toHaveLength(25);
    });

    it('does not share cache entries across different adapters', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), [
        makeMetadata(1, { key: 'priority', value: 'high', value_type: 'string' }),
      ]);
      await open();
      await repo.getAvailableFilters(emptyTree());
      expect(await repo.listMetadataKeys('ticket')).toEqual(['priority']);

      const otherAdapter = await createTestSource({
        entities: [makeEntity({ id: 1, name: 'Z', type: 'ticket' })],
        metadata: [makeMetadata(1, { key: 'severity', value: 'low', value_type: 'string' })],
      });
      const otherRepo = createEntityRepository(otherAdapter);
      const otherFilters = await otherRepo.getAvailableFilters(emptyTree());
      expect(otherFilters.find(f => f.key === 'priority')).toBeUndefined();
      expect(otherFilters.find(f => f.key === 'severity')?.distinctValues).toEqual(['low']);
      expect(await otherRepo.listMetadataKeys('ticket')).toEqual(['severity']);
      await otherAdapter.close();
    });

    it('de-dupes concurrent calls for the same tree into a single query', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), [
        makeMetadata(1, { key: 'priority', value: 'high', value_type: 'string' }),
      ]);
      const source = await open();
      const { sqlStatements } = spyOnQueries(source);
      const [a, b] = await Promise.all([
        repo.getAvailableFilters(emptyTree()),
        repo.getAvailableFilters(emptyTree()),
      ]);
      expect(a).toEqual(b);
      expect(sqlStatements.filter(s => s.includes('str_ranked')).length).toBe(1);
    });

    it('reuses a cached listMetadataKeys result across calls', async () => {
      add(makeEntity({ id: 1, name: 'A', type: 'ticket' }), [
        makeMetadata(1, { key: 'priority', value: 'high', value_type: 'string' }),
      ]);
      const source = await open();
      const { sqlStatements } = spyOnQueries(source);
      const first = await repo.listMetadataKeys('ticket');
      const second = await repo.listMetadataKeys('ticket');
      expect(second).toEqual(first);
      expect(sqlStatements.filter(s => s.includes('entity_metadata')).length).toBe(1);
    });
  });
});
