import { applyChanges } from './applyChanges';
import { boardSummary } from './boardSummary';
import type { Gh } from './gh';
import { planBoard } from './planBoard';
import { readBoard, readBoardItems, readIssues, readPullRequestIssues } from './readBoard';

/** What a run syncs: every card on the board, or the issues an issue or pull request event touched. */
export type SyncTarget = { kind: 'all' } | { kind: 'issue' | 'pull-request'; number: number };

const usage =
  'Usage: bun run sync:board [all] [--dry-run]. Without all, it syncs the issue or pull request ' +
  'named by the SUBJECT (issue, pull-request or all) and NUMBER environment variables.';

/** Reads `bun run sync:board [all] [--dry-run]`, taking an event's subject from SUBJECT and NUMBER. */
export function parseArguments(
  argv: string[],
  env: Record<string, string | undefined>
): { target: SyncTarget; dryRun: boolean } {
  const dryRun = argv.includes('--dry-run');
  const rest = argv.filter(argument => argument !== '--dry-run');
  if (rest.length === 1 && rest[0] === 'all') {
    return { target: { kind: 'all' }, dryRun };
  }
  if (rest.length > 0) {
    throw new Error(usage);
  }
  return { target: eventTarget(env.SUBJECT, Number(env.NUMBER)), dryRun };
}

function eventTarget(subject: string | undefined, number: number): SyncTarget {
  if (subject === 'all') {
    return { kind: 'all' };
  }
  if ((subject === 'issue' || subject === 'pull-request') && Number.isInteger(number)) {
    return { kind: subject, number };
  }
  throw new Error(usage);
}

/** Reads the repo and the board, plans the changes, applies them unless it's a dry run, and summarises. */
export async function syncBoard(gh: Gh, target: SyncTarget, dryRun: boolean): Promise<string> {
  const board = await readBoard(gh);
  const { issues, drafts } = await startingPoint(gh, target);
  const changes = planBoard({ issues: await readIssues(gh, board, issues), drafts });
  if (!dryRun) {
    await applyChanges(gh, board, changes);
  }
  return boardSummary(changes, dryRun);
}

async function startingPoint(gh: Gh, target: SyncTarget) {
  switch (target.kind) {
    case 'all':
      return readBoardItems(gh);
    case 'issue':
      return { issues: [target.number], drafts: [] };
    case 'pull-request':
      return { issues: await readPullRequestIssues(gh, target.number), drafts: [] };
  }
}
