import { describe, expect, it } from 'bun:test';
import { lintSample } from './lintSample';

const DECISION = 'docs/decisions/0002-no-inline-escapes.md';

async function errorsIn(code: string) {
  const findings = await lintSample(code, 'src/domain/sample.ts');
  // noInlineConfig also warns that a directive has no effect; only rule errors matter here.
  return findings.filter(finding => finding.ruleId !== null);
}

describe('inline escapes (decision 0002)', () => {
  it.each([
    ['an eslint-disable block comment', '/* eslint-disable */\nexport const x = 1;\n'],
    ['an eslint-disable-next-line comment', '// eslint-disable-next-line\nexport const x = 1;\n'],
    ['an eslint-disable-line comment', 'export const x = 1; // eslint-disable-line\n'],
    ['an eslint rule config comment', "/* eslint no-console: 'off' */\nexport const x = 1;\n"],
    ['a globals comment', '/* global window */\nexport const x = 1;\n'],
  ])('reports %s, naming where a real exception goes', async (_name, code) => {
    expect(await errorsIn(code)).toEqual([
      {
        ruleId: 'local/no-inline-escape-comments',
        message: expect.stringContaining('eslint.config.js override block'),
      },
    ]);
    expect((await errorsIn(code))[0].message).toContain(DECISION);
  });

  it.each([
    ['@ts-ignore', '// @ts-ignore\nexport const x: number = 1;\n'],
    ['@ts-expect-error', '// @ts-expect-error\nexport const x: number = 1;\n'],
    ['@ts-nocheck', '// @ts-nocheck\nexport const x: number = 1;\n'],
  ])('reports %s, naming the fix for the type error', async (_name, code) => {
    expect(await errorsIn(code)).toEqual([
      {
        ruleId: 'local/no-inline-escape-comments',
        message: expect.stringContaining('Fix the type error'),
      },
    ]);
    expect((await errorsIn(code))[0].message).toContain(DECISION);
  });

  it.each([
    ['as unknown as', 'export const n = (globalThis as unknown as { n: number }).n;\n'],
    ['as any', 'export const n = (globalThis as any).n;\n'],
    ['an any annotation', 'export function id(value: any) {\n  return value;\n}\n'],
  ])('reports %s, naming the typed alternatives', async (_name, code) => {
    expect(await errorsIn(code)).toEqual([
      {
        ruleId: 'no-restricted-syntax',
        message: expect.stringContaining('type guard'),
      },
    ]);
    expect((await errorsIn(code))[0].message).toContain(DECISION);
  });

  it('passes ordinary comments, even ones that start like a directive', async () => {
    const code = `// global scope: Bun emits non-module scripts
// eslint-disable comments are banned: see decision 0002
export const x = 1;
`;

    expect(await errorsIn(code)).toEqual([]);
  });

  it('passes a type narrowed by a guard instead of cast', async () => {
    const code = `function hasCount(value: unknown): value is { count: number } {
  return typeof value === 'object' && value !== null && 'count' in value;
}

export function count(value: unknown): number {
  return hasCount(value) ? value.count : 0;
}
`;

    expect(await errorsIn(code)).toEqual([]);
  });

  it('passes a single cast to a known type', async () => {
    const code = `export const el = document.querySelector('canvas') as HTMLCanvasElement | null;\n`;

    expect(await errorsIn(code)).toEqual([]);
  });
});
