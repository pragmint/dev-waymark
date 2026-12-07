import { boardNumber, repository, repositorySlug } from './boardConstants';
import type { Gh } from './gh';
import type { PlannedChange } from './planBoard';
import type { Board } from './readBoard';

/** Makes each planned change on GitHub, in order. */
export async function applyChanges(gh: Gh, board: Board, changes: PlannedChange[]): Promise<void> {
  for (const change of changes) {
    await apply(gh, board, change);
  }
}

async function apply(gh: Gh, board: Board, change: PlannedChange): Promise<void> {
  switch (change.kind) {
    case 'close':
      await gh(issueCommand('close', change.number, '--reason', change.reason));
      return;
    case 'label':
      await gh(issueCommand('edit', change.number, '--add-label', change.label));
      return;
    case 'unlabel':
      await gh(issueCommand('edit', change.number, '--remove-label', change.label));
      return;
    case 'archive':
      await gh([
        'project',
        'item-archive',
        String(boardNumber),
        '--owner',
        repository.owner,
        '--id',
        change.subject.itemId,
      ]);
      return;
    case 'reopen':
      await gh(issueCommand('reopen', change.number));
      return;
    case 'comment':
      await gh(issueCommand('comment', change.number, '--body', change.body));
      return;
    case 'setIssueStatus': {
      const statusId = board.issueStatusIds?.[change.to];
      if (statusId === undefined) {
        throw new Error(`The repo has no ${change.to} issue status to set on ${change.url}`);
      }
      await gh([
        'api',
        'graphql',
        '-f',
        `query=${setIssueStatusMutation}`,
        '-f',
        `issueId=${change.issueId}`,
        '-f',
        `statusId=${statusId}`,
      ]);
      return;
    }
    case 'setStatus': {
      const { subject } = change;
      const itemId =
        'draft' in subject
          ? subject.itemId
          : (subject.itemId ?? (await addToBoard(gh, subject.url)));
      await gh([
        'project',
        'item-edit',
        '--project-id',
        board.id,
        '--field-id',
        board.statusField,
        '--id',
        itemId,
        '--single-select-option-id',
        board.options[change.to],
      ]);
    }
  }
}

/** Sets an issue's status, which closes or reopens it when the status does. */
const setIssueStatusMutation =
  'mutation($issueId:ID!,$statusId:ID!){setIssueStatus(input:{issueId:$issueId,statusId:$statusId}){issue{number}}}';

/** `gh issue <verb> <number> --repo pragmint/dev-waymark`, then the rest. */
function issueCommand(verb: string, number: number, ...rest: string[]): string[] {
  return ['issue', verb, String(number), '--repo', repositorySlug, ...rest];
}

async function addToBoard(gh: Gh, url: string): Promise<string> {
  const item = await gh([
    'project',
    'item-add',
    String(boardNumber),
    '--owner',
    repository.owner,
    '--url',
    url,
    '--format',
    'json',
    '--jq',
    '.id',
  ]);
  return item.trim();
}
