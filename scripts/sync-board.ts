// Syncs the dev-waymark project board with the repo: `bun run sync:board [all] [--dry-run]`.
// See docs/decisions/0007-derive-board-status-from-the-repo.md.
import { appendFile } from 'node:fs/promises';
import { ghRunner } from './syncBoard/gh';
import { parseArguments, syncBoard } from './syncBoard/syncBoard';

const { target, dryRun } = parseArguments(process.argv.slice(2), process.env);
const summary = await syncBoard(ghRunner(), target, dryRun);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY !== undefined) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
