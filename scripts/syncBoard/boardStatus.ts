import {
  boardStatuses,
  type BoardStatus,
  type IssueSnapshot,
  type LinkedPullRequest,
} from './boardSnapshot';
import { boardApp, movesManually } from './boardConstants';
import { issueStatusMove } from './issueStatus';

const readyLabels = ['ready-for-agent', 'ready-for-human'];

const notDoneReasons = ['NOT_PLANNED', 'DUPLICATE'];

/** The Status of an issue's sub-issue, or undefined when the run can't tell. */
export type SubIssueStatus = (number: number) => BoardStatus | undefined;

/** Whether a change was made by a person (anyone but the board App), naming them if so. */
export function byPerson(actor: string | undefined): actor is string {
  return actor !== undefined && actor !== boardApp && actor !== `${boardApp}[bot]`;
}

/**
 * A person's latest move of an issue: a drag of its card, or a change to its issue status that the
 * card hasn't followed yet. `by` names who dragged the card; GitHub doesn't say who changed a status.
 */
export type Drag = { to: BoardStatus | undefined; at: string; by: string | undefined };

export function dragOf(issue: IssueSnapshot): Drag | undefined {
  const statusMove = issueStatusMove(issue);
  if (statusMove !== undefined) {
    return { ...statusMove, by: undefined };
  }
  const lastChange = issue.card?.lastChange;
  return lastChange !== undefined && byPerson(lastChange.actor)
    ? { to: issue.card?.status, at: lastChange.at, by: lastChange.actor }
    : undefined;
}

/**
 * The Status the rules give an issue, first match wins, or undefined when the sync leaves the issue
 * alone. An issue labelled `moves-manually` moves only to follow a change to its issue status.
 */
export function boardStatus(
  issue: IssueSnapshot,
  subIssueStatus: SubIssueStatus
): BoardStatus | undefined {
  if (issue.labels.includes(movesManually)) {
    return issueStatusMove(issue)?.to;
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
  // A claim is a person's move to In progress, kept once the sync has moved the card there to
  // follow the issue's status.
  const claimed =
    dragOf(issue)?.to === 'In progress' ||
    (issue.card?.status === 'In progress' && issue.issueStatus?.name === 'In progress');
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
