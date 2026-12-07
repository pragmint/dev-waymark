import type { BoardStatus, Card, IssueSnapshot, Snapshot, StatusChange } from './boardSnapshot';
import { boardStatus, movesManually, openSubIssues } from './boardStatus';

/**
 * The card a Status change is for: an issue's, whose item id is undefined when it isn't on the board
 * yet, so it's added first; or a draft's, named by its title.
 */
export type Subject =
  | { number: number; url: string; itemId: string | undefined }
  | { draft: string; itemId: string };

export type PlannedChange =
  | {
      kind: 'setStatus';
      subject: Subject;
      from: BoardStatus | undefined;
      to: BoardStatus;
      lastChange: StatusChange | undefined;
    }
  | { kind: 'reopen'; number: number; url: string }
  | { kind: 'comment'; number: number; url: string; body: string };

/** Works out every change that brings the board in line with the repo. Pure: snapshot in, changes out. */
export function planBoard(snapshot: Snapshot): PlannedChange[] {
  const issues = new Map(snapshot.issues.map(issue => [issue.number, asRevived(issue)]));
  const settled = new Map<number, BoardStatus | undefined>();

  const statusOf = (number: number): BoardStatus | undefined => {
    const issue = issues.get(number);
    if (issue === undefined) {
      return undefined;
    }
    if (!settled.has(number)) {
      // Settled as unknown first, so a sub-issue loop can't recurse forever.
      settled.set(number, undefined);
      settled.set(number, boardStatus(issue, statusOf));
    }
    // An issue the rules leave alone settles at its card's own Status, so it never moves.
    return settled.get(number) ?? issue.card?.status;
  };

  return [
    ...snapshot.issues.flatMap(issue => [
      ...revival(issue),
      ...setStatus(
        { number: issue.number, url: issue.url, itemId: issue.card?.itemId },
        issue.card,
        statusOf(issue.number)
      ),
    ]),
    ...snapshot.drafts.flatMap(draft =>
      setStatus({ draft: draft.title, itemId: draft.card.itemId }, draft.card, 'Backlog')
    ),
  ];
}

/** JTSC's sub-issue revival: a closed issue with open sub-issues isn't finished, so it reopens. */
function revives(issue: IssueSnapshot): boolean {
  return (
    issue.state === 'CLOSED' &&
    !issue.labels.includes(movesManually) &&
    openSubIssues(issue).length > 0
  );
}

function asRevived(issue: IssueSnapshot): IssueSnapshot {
  return revives(issue) ? { ...issue, state: 'OPEN', stateReason: null } : issue;
}

function revival(issue: IssueSnapshot): PlannedChange[] {
  if (!revives(issue)) {
    return [];
  }
  const subIssues = openSubIssues(issue)
    .map(number => `#${number}`)
    .join(', ');
  return [
    { kind: 'reopen', number: issue.number, url: issue.url },
    {
      kind: 'comment',
      number: issue.number,
      url: issue.url,
      body: `Revived because these sub-issues are still open: ${subIssues}.`,
    },
  ];
}

function setStatus(
  subject: Subject,
  card: Card | undefined,
  to: BoardStatus | undefined
): PlannedChange[] {
  if (to === undefined || card?.status === to) {
    return [];
  }
  return [
    {
      kind: 'setStatus',
      subject,
      from: card?.status,
      to,
      lastChange: card?.lastChange,
    },
  ];
}
