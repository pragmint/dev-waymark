import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { messages } from './protect-checks';

const HOOK = join(import.meta.dir, 'protect-checks.ts');
const ROOT = '/repo';

type ToolInput = Record<string, unknown>;

async function runHook(toolName: string, toolInput: ToolInput) {
  const proc = Bun.spawn(['bun', HOOK], {
    stdin: new Blob([
      JSON.stringify({
        hook_event_name: 'PreToolUse',
        cwd: ROOT,
        tool_name: toolName,
        tool_input: toolInput,
      }),
    ]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return { stdout, exitCode };
}

function askedWith(stdout: string, reason: string) {
  expect(JSON.parse(stdout)).toEqual({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: reason,
    },
  });
}

const PROTECTED = [
  'eslint.config.js',
  'eslint-rules/no-nested-try.js',
  'eslint-rules/lintSample.ts',
  'scripts/check-no-manual-interfaces-in-schemas.ts',
  'scripts/baseline.ts',
  'scripts/claude_hooks/check.sh',
  'scripts/claude_hooks/protect-checks.ts',
  'tsconfig.json',
  'tsconfig.build.json',
  '.claude/settings.json',
  'eslint-suppressions.json',
];

describe('protect-checks hook', () => {
  describe.each(PROTECTED)('%s', path => {
    test.each([
      ['Edit', { file_path: `${ROOT}/${path}`, old_string: 'a', new_string: 'b' }],
      ['Write', { file_path: `${ROOT}/${path}`, content: 'x' }],
      ['MultiEdit', { file_path: `${ROOT}/${path}`, edits: [] }],
    ])('%s asks', async (tool, input) => {
      const { stdout, exitCode } = await runHook(tool, input);
      expect(exitCode).toBe(0);
      askedWith(stdout, messages.protectedPath);
    });

    test('a relative path asks too', async () => {
      askedWith(
        (await runHook('Write', { file_path: path, content: '' })).stdout,
        messages.protectedPath
      );
    });
  });

  test.each([
    `echo '{}' > eslint-suppressions.json`,
    `cat >> eslint.config.js <<'EOF'\n// x\nEOF`,
    `sed -i '' 's/error/off/' eslint.config.js`,
    `sed -i.bak -e 's/a/b/' tsconfig.json`,
    `perl -pi -e 's/a/b/' eslint-rules/no-nested-try.js`,
    `jq . x.json | tee .claude/settings.json`,
    `mv /tmp/rule.js eslint-rules/no-nested-try.js`,
    `cp /tmp/config.js ./eslint.config.js`,
    `rm scripts/check-no-manual-interfaces-in-schemas.ts`,
    `git checkout main -- eslint.config.js`,
    `bun fix && echo 1 > /repo/tsconfig.json`,
  ])('Bash writing a protected path asks: %s', async command => {
    askedWith((await runHook('Bash', { command })).stdout, messages.protectedPath);
  });

  test.each([
    'bunx eslint . --suppress-all',
    'npx eslint src --suppress-rule no-nested-try',
    'bunx eslint . --suppress-rule=local/no-nested-try',
  ])('eslint suppression asks: %s', async command => {
    askedWith((await runHook('Bash', { command })).stdout, messages.suppressions);
  });

  test.each([
    ['Edit', { file_path: `${ROOT}/src/domain/parseDate.ts`, old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: `${ROOT}/docs/decisions/0007-new.md`, content: 'x' }],
    ['Write', { file_path: `${ROOT}/scripts/checkMessages.ts`, content: 'x' }],
    ['Read', { file_path: `${ROOT}/eslint.config.js` }],
    ['Bash', { command: 'cat eslint.config.js' }],
    ['Bash', { command: 'grep -n rules eslint.config.js > /tmp/rules.txt' }],
    ['Bash', { command: 'cp eslint.config.js /tmp/config.js' }],
    ['Bash', { command: 'bun check && bun test' }],
    ['Bash', { command: 'bunx eslint . --prune-suppressions' }],
    ['Bash', { command: 'git diff tsconfig.json' }],
  ])('an ordinary %s passes with no output', async (tool, input) => {
    const { stdout, exitCode } = await runHook(tool, input);
    expect(exitCode).toBe(0);
    expect(stdout).toBe('');
  });
});
