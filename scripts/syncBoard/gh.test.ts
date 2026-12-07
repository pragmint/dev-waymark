import { describe, expect, test } from 'bun:test';
import { ghRunner } from './gh';

describe('ghRunner', () => {
  test('returns what the command prints', async () => {
    expect(await ghRunner('echo')(['issue', '5'])).toBe('issue 5\n');
  });

  test('fails with the exit code when the command does', async () => {
    await expect(ghRunner('false')(['issue'])).rejects.toThrow('false issue failed (exit 1)');
  });
});
