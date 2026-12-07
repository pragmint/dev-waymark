import { boardStatuses, type BoardStatus, type IssueSnapshot } from './boardSnapshot';

const readyLabels = ['ready-for-agent', 'ready-for-human'];

const notDoneReasons = ['NOT_PLANNED', 'DUPLICATE'];

/** The Status of an issue's sub-issue, or undefined when the run can't tell. */
export type SubIssueStatus = (number: number) => BoardStatus | undefined;

/** The label that tells the sync to leave an issue alone. */
export const movesManually = 'moves-manually';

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
    return notDoneReasons.includes(issue.stateReason ?? '') ? 'Not done' : 'Done';
  }
  return openStatus(issue, subIssueStatus);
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
  if (issue.pullRequests.some(pullRequest => pullRequest.state === 'CLOSED')) {
    return 'Not done';
  }
  return issue.labels.some(label => readyLabels.includes(label)) ? 'Ready' : 'Backlog';
}

export function openSubIssues(issue: IssueSnapshot): number[] {
  return issue.subIssues
    .filter(subIssue => subIssue.state === 'OPEN')
    .map(subIssue => subIssue.number);
}

function leastAdvancedOf(statuses: (BoardStatus | undefined)[]): BoardStatus | undefined {
  return boardStatuses.find(status => statuses.includes(status));
}
