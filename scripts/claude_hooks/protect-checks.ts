// PreToolUse hook: changing a check, its config or a baseline needs the user's OK.

export const messages = {
  protectedPath:
    "This file is a check, its config or a baseline. Checks steer code to the design the decisions in docs/decisions/ ask for, so loosening one is the repo owner's call. Fix the code the check flags instead; if the rule looks wrong for this case, stop, explain the case to the user and ask. See docs/decisions/0002-no-inline-escapes.md",
  suppressions:
    "eslint --suppress-all and --suppress-rule add baseline entries, which hide violations instead of fixing them. Fix the violations; a new baseline entry is the repo owner's call, so ask the user first. See docs/decisions/0002-no-inline-escapes.md",
};

type Payload = { tool_name?: string; tool_input?: { file_path?: unknown; command?: unknown } };

const PROTECTED = [
  /(^|\/)eslint\.config\.js$/,
  /(^|\/)eslint-rules\//,
  /(^|\/)scripts\/check-[^/]+\.ts$/,
  /(^|\/)scripts\/baseline\.ts$/,
  /(^|\/)scripts\/claude_hooks\//,
  /(^|\/)tsconfig[^/]*\.json$/,
  /(^|\/)\.claude\/settings\.json$/,
  /(^|\/)eslint-suppressions\.json$/,
];

export function isProtected(path: string): boolean {
  const normalized = path.replace(/^['"]|['"]$/g, '').replace(/^\.\//, '');
  return PROTECTED.some(pattern => pattern.test(normalized));
}

const WRITES_ANY_ARG = new Set(['tee', 'mv', 'rm', 'ln', 'truncate', 'touch', 'install', 'unlink']);
const GIT_WRITES = new Set(['checkout', 'restore', 'rm', 'mv']);

function redirectTargets(segment: string): string[] {
  return [...segment.matchAll(/>>?\|?\s*([^\s&;|<>]+)/g)].map(match => match[1]);
}

// The arguments a command in one pipeline segment writes to.
function writtenArgs(words: string[]): string[] {
  const start = words.findIndex(word => !/^\w+=/.test(word) && word !== 'sudo');
  const [command = '', ...args] = start === -1 ? [] : words.slice(start);
  const name = command.split('/').pop() ?? '';
  if (WRITES_ANY_ARG.has(name)) return args;
  if (name === 'cp') return args.slice(-1);
  if (name === 'sed' && args.some(arg => /^(-i|--in-place)/.test(arg))) return args;
  if (name === 'perl' && args.some(arg => /^-\w*i/.test(arg))) return args;
  if (name === 'git' && GIT_WRITES.has(args[0] ?? '')) return args;
  return [];
}

export function writesProtectedPath(command: string): boolean {
  return command
    .split(/&&|\|\||[;|\n]/)
    .some(segment =>
      [...redirectTargets(segment), ...writtenArgs(segment.trim().split(/\s+/))].some(isProtected)
    );
}

export function addsSuppressions(command: string): boolean {
  return /\beslint\b[^;&|\n]*--suppress-(all|rule)\b/.test(command);
}

export function reasonToAsk(payload: Payload): string | undefined {
  const { file_path: filePath, command } = payload.tool_input ?? {};
  if (['Edit', 'Write', 'MultiEdit'].includes(payload.tool_name ?? '')) {
    return typeof filePath === 'string' && isProtected(filePath)
      ? messages.protectedPath
      : undefined;
  }
  if (payload.tool_name !== 'Bash' || typeof command !== 'string') return undefined;
  if (addsSuppressions(command)) return messages.suppressions;
  return writesProtectedPath(command) ? messages.protectedPath : undefined;
}

if (import.meta.main) {
  const reason = reasonToAsk(JSON.parse(await Bun.stdin.text()));
  if (reason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: reason,
        },
      })
    );
  }
}
