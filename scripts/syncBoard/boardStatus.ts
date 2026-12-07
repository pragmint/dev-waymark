import {
  boardStatuses,
  type BoardStatus,
  type IssueSnapshot,
  type LinkedPullRequest,
} from './boardSnapshot';

const readyLabels = ['ready-for-agent', 'ready-for-human'];

const notDoneReasons = ['NOT_PLANNED', 'DUPLICATE'];

/** The Status of an issue's sub-issue, or undefined when the run can't tell. */
export type SubIssueStatus = (number: number) => BoardStatus | undefined;

/** The label that tells the sync to leave an issue alone. */
export const movesManually = 'moves-manually';

/** The label the sync adds when a person revives an issue. */
export const revived = 'revived';

/**
 * The board App the sync runs as. GitHub's GraphQL API names it without the `[bot]` suffix its REST
 * API adds, so both forms are the App.
 */
export const boardApp = 'dev-waymark-board';

/** Whether a change was made by a person (anyone but the board App), naming them if so. */
export function byPerson(actor: string | undefined): actor is string {
  return actor !== undefined && actor !== boardApp && actor !== `${boardApp}[bot]`;
}

/**
 * The Status the rules give an issue, first match wins, or undefined when the sync leaves the issue
 * alone.
 */
export function boardStatus(
  issue: IssueSnapshot,
  subIssueStatus: SubIssueStatus
): BoardStatus | undefined {
  if (issue.labels.includes(movesManually)) {
    return undefined;
  }
  if (issue.state === 'CLOSED') {
    return closedAsNotDone(issue) ? 'Not done' : 'Done';
  }
  return openStatus(issue, subIssueStatus);
}

/** Whether an issue was closed as not planned or duplicate, rather than as completed. */
export function closedAsNotDone(issue: Pick<IssueSnapshot, 'stateReason'>): boolean {
  return notDoneReasons.includes(issue.stateReason ?? '');
}

function openStatus(issue: IssueSnapshot, subIssueStatus: SubIssueStatus): BoardStatus {
  const open = issue.pullRequests.filter(pullRequest => pullRequest.state === 'OPEN');
  if (open.some(pullRequest => !pullRequest.isDraft)) {
    return 'In review';
  }
  if (open.length > 0) {
    return 'In progress';
  }
  const leastAdvanced = leastAdvancedOf(openSubIssues(issue).map(subIssueStatus));
  if (leastAdvanced !== undefined) {
    return leastAdvanced;
  }
  if (closedPullRequests(issue).length > 0) {
    return 'Not done';
  }
  if (!issue.labels.some(label => readyLabels.includes(label))) {
    return 'Backlog';
  }
  const claimed = issue.card?.status === 'In progress' && byPerson(issue.card.lastChange?.actor);
  return claimed ? 'In progress' : 'Ready';
}

/** The issue's linked PRs closed unmerged, leaving out any closed before it was last revived. */
export function closedPullRequests(issue: IssueSnapshot): LinkedPullRequest[] {
  return issue.pullRequests.filter(
    pullRequest =>
      pullRequest.state === 'CLOSED' &&
      (issue.revivedAt === null ||
        pullRequest.closedAt === null ||
        pullRequest.closedAt > issue.revivedAt)
  );
}

export function openSubIssues(issue: IssueSnapshot): number[] {
  return issue.subIssues
    .filter(subIssue => subIssue.state === 'OPEN')
    .map(subIssue => subIssue.number);
}

function leastAdvancedOf(statuses: (BoardStatus | undefined)[]): BoardStatus | undefined {
  return boardStatuses.find(status => statuses.includes(status));
}
