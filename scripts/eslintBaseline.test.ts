import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Decision 0002: an ESLint check's baseline is ESLint's own bulk suppressions file,
// eslint-suppressions.json at the repo root, which `eslint .` reads by default.
const ESLINT = join(import.meta.dir, '..', 'node_modules', '.bin', 'eslint');
const project = mkdtempSync(join(tmpdir(), 'eslint-baseline-'));
writeFileSync(
  join(project, 'eslint.config.js'),
  "export default [{ rules: { 'no-debugger': 'error' } }];\n"
);
afterAll(() => rmSync(project, { recursive: true, force: true }));

function eslint(...args: string[]): number {
  return Bun.spawnSync([ESLINT, ...args], { cwd: project, stdout: 'ignore', stderr: 'ignore' })
    .exitCode;
}

describe('bun check reads the ESLint baseline', () => {
  it('runs eslint . with the default suppressions file and fails on unpruned entries', () => {
    const packageJson = JSON.parse(
      readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')
    );
    const check: string = packageJson.scripts.check;

    expect(check).toContain('eslint .');
    expect(check).not.toContain('--pass-on-unpruned-suppressions');
    expect(check).not.toContain('--suppressions-location');
  });

  it('fails on a violation beyond the baseline, and on a baseline entry that no longer matches', () => {
    writeFileSync(join(project, 'a.js'), 'debugger;\n');
    expect(eslint('--suppress-all', '.')).toBe(0);
    expect(eslint('.')).toBe(0);

    writeFileSync(join(project, 'a.js'), 'debugger;\ndebugger;\n');
    expect(eslint('.')).toBe(1);

    writeFileSync(join(project, 'a.js'), 'export {};\n');
    expect(eslint('.')).toBe(2);
  });
});
