import { describe, expect, test } from 'bun:test';
import { readJobEnv, stableId } from './contract';

const CLIENT = 'apache-kafka';

describe('stableId', () => {
  test('matches the runner’s stable_id for the same client, kind and key', () => {
    // KAFKA-1 and KAFKA-17000 in the Kafka tickets, keyed by their Jira ids.
    expect(stableId(CLIENT, 'jira', '12514638')).toBe(969896219318802n);
    expect(stableId(CLIENT, 'jira', '13583298')).toBe(794919297013675n);
  });

  test('fits in 53 bits', () => {
    expect(stableId(CLIENT, 'kind', 'key')).toBeLessThanOrEqual(BigInt(Number.MAX_SAFE_INTEGER));
  });
});

describe('readJobEnv', () => {
  const env = {
    WAYMARK_INPUTS: '{"entity_metadata": "file:///waymark/in/entity_metadata.parquet"}',
    WAYMARK_CHANGES: '{}',
    WAYMARK_PARAMS: '{"client": "apache-kafka"}',
    WAYMARK_OUTPUT: '/waymark/out/output.parquet',
  };

  test('reads the inputs, changes, params and output', () => {
    expect(readJobEnv(env)).toMatchObject({
      inputs: { entity_metadata: 'file:///waymark/in/entity_metadata.parquet' },
      changes: {},
      params: { client: 'apache-kafka' },
      output: '/waymark/out/output.parquet',
    });
  });

  test('refuses a missing variable', () => {
    expect(() => readJobEnv({ ...env, WAYMARK_OUTPUT: undefined })).toThrow('WAYMARK_OUTPUT');
    expect(() => readJobEnv({ ...env, WAYMARK_INPUTS: undefined })).toThrow('WAYMARK_INPUTS');
  });
});
