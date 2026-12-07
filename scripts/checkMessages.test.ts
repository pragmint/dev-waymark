import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  collectCheckMessages,
  configMessages,
  decisionLinks,
  fitnessScriptsIn,
} from './checkMessages';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('decision 0001: every check message names the fix and links an accepted decision', async () => {
  const messages = await collectCheckMessages(root);

  it('finds the custom rules, the config messages and the fitness scripts', () => {
    const checks = new Set(messages.map(({ check }) => check));
    expect(checks).toContain('eslint-rules/no-nested-try.js');
    expect(checks).toContain('no-restricted-imports');
    expect(checks).toContain('scripts/check-no-manual-interfaces-in-schemas.ts');
  });

  it.each(messages.map(({ check, message }) => [check, message]))('%s: %s', (_check, message) => {
    const links = decisionLinks(message);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const path = join(root, link);
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path, 'utf8')).toMatch(/^status: accepted/m);
    }
  });
});

describe('decisionLinks', () => {
  it('returns each docs/decisions/ link in a message', () => {
    expect(
      decisionLinks('Do X. See docs/decisions/0001-a-b.md and docs/decisions/0002-c.md.')
    ).toEqual(['docs/decisions/0001-a-b.md', 'docs/decisions/0002-c.md']);
  });

  it('returns nothing for a message without a link', () => {
    expect(decisionLinks('Nested try statements are not allowed.')).toEqual([]);
  });
});

describe('configMessages', () => {
  it('reads `message` options from rule settings, at any depth', () => {
    const config = [
      { rules: { 'no-console': 'error', semi: ['error', 'always'] } },
      { rules: { 'no-restricted-imports': ['error', { patterns: [{ message: 'Use Y.' }] }] } },
      { ignores: ['dist'] },
    ];

    expect(configMessages(config)).toEqual([{ check: 'no-restricted-imports', message: 'Use Y.' }]);
  });
});

describe('fitnessScriptsIn', () => {
  it('lists the check-*.ts scripts a package script runs', () => {
    expect(
      fitnessScriptsIn(
        'eslint . && bun scripts/check-a.ts && bun scripts/build.ts && bun scripts/check-b-c.ts'
      )
    ).toEqual(['scripts/check-a.ts', 'scripts/check-b-c.ts']);
  });
});
