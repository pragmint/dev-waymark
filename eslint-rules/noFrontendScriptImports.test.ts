import { describe, expect, it } from 'bun:test';
import { lintSample } from './lintSample';

describe('no-restricted-imports: server code and frontend scripts', () => {
  it('reports a server module importing a frontend script, naming the fix', async () => {
    const code = `import { initFilters } from '../frontend/scripts/filters';

export const handler = initFilters;
`;

    const findings = await lintSample(code, 'src/handlers/sample.ts');

    expect(findings).toEqual([
      {
        ruleId: 'no-restricted-imports',
        message: expect.stringContaining('Move shared types to src/schemas/'),
      },
    ]);
    expect(findings[0].message).toContain(
      'docs/decisions/0005-server-code-never-imports-frontend-scripts.md'
    );
  });

  it('passes when the server module imports the shared schema', async () => {
    const code = `import { cloneTreeWithoutKey } from '../schemas/filterTree';

export const handler = cloneTreeWithoutKey;
`;

    expect(await lintSample(code, 'src/handlers/sample.ts')).toEqual([]);
  });

  it('lets frontend code import a frontend script', async () => {
    const code = `import { initFilters } from '../../frontend/scripts/filters';

export const start = initFilters;
`;

    expect(await lintSample(code, 'src/frontend/Pages/sample.ts')).toEqual([]);
  });
});
