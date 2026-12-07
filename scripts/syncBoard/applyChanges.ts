import type { Gh } from './gh';
import type { PlannedChange } from './planBoard';
import { boardNumber, repository, type Board } from './readBoard';

const repo = `${repository.owner}/${repository.name}`;

/** Makes each planned change on GitHub, in order. */
export async function applyChanges(gh: Gh, board: Board, changes: PlannedChange[]): Promise<void> {
  for (const change of changes) {
    await apply(gh, board, change);
  }
}

async function apply(gh: Gh, board: Board, change: PlannedChange): Promise<void> {
  switch (change.kind) {
    case 'close':
      await gh([
        'issue',
        'close',
        String(change.number),
        '--repo',
        repo,
        '--reason',
        'not planned',
      ]);
      return;
    case 'label':
      await gh([
        'issue',
        'edit',
        String(change.number),
        '--repo',
        repo,
        '--add-label',
        change.label,
      ]);
      return;
    case 'unlabel':
      await gh([
        'issue',
        'edit',
        String(change.number),
        '--repo',
        repo,
        '--remove-label',
        change.label,
      ]);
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
      await gh(['issue', 'reopen', String(change.number), '--repo', repo]);
      return;
    case 'comment':
      await gh(['issue', 'comment', String(change.number), '--repo', repo, '--body', change.body]);
      return;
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
