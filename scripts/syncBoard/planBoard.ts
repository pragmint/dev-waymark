import type { BoardStatus, Card, Snapshot, StatusChange } from './boardSnapshot';
import { boardStatus } from './boardStatus';
import { issueChanges } from './issueChanges';
import { issueStatusChanges, type IssueStatus } from './issueStatus';

/** An issue, by its number and its URL. */
export type IssueRef = { number: number; url: string };

/** A draft card, named by its title. */
export type DraftRef = { draft: string; itemId: string };

/**
 * The card a Status change is for: an issue's, whose item id is undefined when it isn't on the board
 * yet, so it's added first; or a draft's.
 */
export type CardRef = (IssueRef & { itemId: string | undefined }) | DraftRef;

export type PlannedChange =
  | {
      kind: 'setStatus';
      subject: CardRef;
      from: BoardStatus | undefined;
      to: BoardStatus;
      lastChange: StatusChange | undefined;
    }
  | { kind: 'archive'; subject: DraftRef }
  | ({ kind: 'close'; reason: 'completed' | 'not planned' } & IssueRef)
  | ({ kind: 'reopen' } & IssueRef)
  | ({ kind: 'label' | 'unlabel'; label: string } & IssueRef)
  | ({ kind: 'comment'; body: string } & IssueRef)
  | ({
      kind: 'setIssueStatus';
      issueId: string;
      from: IssueStatus | undefined;
      to: IssueStatus;
    } & IssueRef);

/** Works out every change that brings the board in line with the repo. Pure: snapshot in, changes out. */
export function planBoard(snapshot: Snapshot): PlannedChange[] {
  const changed = new Map(snapshot.issues.map(issue => [issue.number, issueChanges(issue)]));
  const settled = new Map<number, BoardStatus | undefined>();

  const statusOf = (number: number): BoardStatus | undefined => {
    const issue = changed.get(number)?.issue;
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
    ...snapshot.issues.flatMap(issue => {
      const { issue: after, changes } = changed.get(issue.number) ?? { issue, changes: [] };
      // Only the issues a run is about, and their parents, are added to the board, so a run never
      // drags in a whole family of sub-issues; auto-add sub-issues covers those.
      if (issue.card === undefined && issue.readForFamily) {
        return changes;
      }
      const column = statusOf(issue.number);
      return [
        ...changes,
        ...setStatus(
          { number: issue.number, url: issue.url, itemId: issue.card?.itemId },
          issue.card,
          column
        ),
        ...issueStatusChanges(after, column),
      ];
    }),
    ...snapshot.drafts.flatMap(draft => {
      const subject = { draft: draft.title, itemId: draft.card.itemId };
      // The sync never puts a draft at Not done, so one there was dragged by a person to throw it away.
      return draft.card.status === 'Not done'
        ? [{ kind: 'archive' as const, subject }]
        : setStatus(subject, draft.card, 'Backlog');
    }),
  ];
}

function setStatus(
  subject: CardRef,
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
