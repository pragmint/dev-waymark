// An issue's own status (GitHub's issue status, not its card's Status on the board), and how it
// lines up with the board's columns. The sync keeps the two in step.
import type { BoardStatus, IssueSnapshot } from './boardSnapshot';
import { movesManually } from './boardConstants';
import type { PlannedChange } from './planBoard';

/** The repo's issue statuses. Done, Not planned and Duplicate close an issue; the rest open it. */
export const issueStatuses = [
  'Backlog',
  'Todo',
  'In progress',
  'In review',
  'Done',
  'Not planned',
  'Duplicate',
] as const;

export type IssueStatus = (typeof issueStatuses)[number];

const statusForColumn: Record<BoardStatus, IssueStatus> = {
  'Not done': 'Not planned',
  Backlog: 'Backlog',
  Ready: 'Todo',
  'In progress': 'In progress',
  'In review': 'In review',
  Done: 'Done',
};

const columnForStatus: Record<IssueStatus, BoardStatus> = {
  Backlog: 'Backlog',
  Todo: 'Ready',
  'In progress': 'In progress',
  'In review': 'In review',
  Done: 'Done',
  'Not planned': 'Not done',
  Duplicate: 'Not done',
};

/** The columns whose issue status leaves the issue open. */
const openColumns: BoardStatus[] = ['Backlog', 'Ready', 'In progress', 'In review'];

/** The column an issue status puts an issue in. */
export function columnOf(status: IssueStatus): BoardStatus {
  return columnForStatus[status];
}

/**
 * A change to the issue's status that the card hasn't followed yet: the column it puts the issue in
 * and when, when that column isn't the card's and the change came after the card's last move.
 */
export function issueStatusMove(
  issue: Pick<IssueSnapshot, 'issueStatus' | 'card'>
): { to: BoardStatus; at: string } | undefined {
  const name = issue.issueStatus?.name;
  const at = issue.issueStatus?.changedAt;
  if (name === undefined || at === undefined) {
    return undefined;
  }
  const to = columnOf(name);
  const cardAt = issue.card?.lastChange?.at;
  return to !== issue.card?.status && (cardAt === undefined || at > cardAt)
    ? { to, at }
    : undefined;
}

/**
 * Sets the issue's status to match the column its card ends up in. The sync sets an open issue's
 * status while its card is in an open column; a closed issue's comes from GitHub when it closes.
 * An issue labelled `moves-manually` follows its card wherever it goes, closing or reopening with
 * it, unless the issue's status changed last, when the card follows the issue instead.
 */
export function issueStatusChanges(
  issue: IssueSnapshot,
  column: BoardStatus | undefined
): PlannedChange[] {
  const current = issue.issueStatus;
  if (current === undefined || column === undefined) {
    return [];
  }
  if (current.name !== undefined && columnOf(current.name) === column) {
    return [];
  }
  const followsCard =
    issue.labels.includes(movesManually) ||
    (issue.state === 'OPEN' && openColumns.includes(column));
  if (!followsCard) {
    return [];
  }
  return [
    {
      kind: 'setIssueStatus',
      number: issue.number,
      url: issue.url,
      issueId: issue.id,
      from: current.name,
      to: statusForColumn[column],
    },
  ];
}
