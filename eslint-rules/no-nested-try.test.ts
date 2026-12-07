import { describe, expect, it } from 'bun:test';
import { lintSample } from './lintSample';

describe('local/no-nested-try', () => {
  it('reports a try nested in another try in the same function, naming the fix', async () => {
    const code = `export function load(raw: string): unknown {
  try {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  } finally {
    console.log('done');
  }
}
`;

    const findings = await lintSample(code, 'src/domain/sample.ts');

    expect(findings).toEqual([
      {
        ruleId: 'local/no-nested-try',
        message: expect.stringContaining('Move the inner try into its own function'),
      },
    ]);
    expect(findings[0].message).toContain('docs/decisions/0003-no-nested-try.md');
  });

  it('passes when the inner try lives in its own function', async () => {
    const code = `function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function load(raw: string): unknown {
  try {
    return parse(raw);
  } finally {
    console.log('done');
  }
}
`;

    expect(await lintSample(code, 'src/domain/sample.ts')).toEqual([]);
  });
});
