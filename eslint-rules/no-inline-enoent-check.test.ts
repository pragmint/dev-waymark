import { describe, expect, it } from 'bun:test';
import { lintSample } from './lintSample';

describe('local/no-inline-enoent-check', () => {
  it('reports an inline ENOENT comparison, naming the fix', async () => {
    const code = `export function isMissing(error: NodeJS.ErrnoException): boolean {
  return error.code === 'ENOENT';
}
`;

    const findings = await lintSample(code, 'src/domain/sample.ts');

    expect(findings).toEqual([
      {
        ruleId: 'local/no-inline-enoent-check',
        message: expect.stringContaining('Call isEnoentError(error)'),
      },
    ]);
    expect(findings[0].message).toContain('docs/decisions/0004-check-enoent-with-isenoenterror.md');
  });

  it('passes when isEnoentError() does the check', async () => {
    const code = `import { isEnoentError } from '../loaders/isEnoentError';

export function isMissing(error: unknown): boolean {
  return isEnoentError(error);
}
`;

    expect(await lintSample(code, 'src/domain/sample.ts')).toEqual([]);
  });
});
