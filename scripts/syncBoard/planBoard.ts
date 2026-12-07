import type { BoardStatus, Card, Snapshot, StatusChange } from './boardSnapshot';
import { boardStatus } from './boardStatus';
import { issueChanges } from './issueChanges';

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
  | { kind: 'archive'; subject: Extract<Subject, { draft: string }> }
  | { kind: 'close'; number: number; url: string }
  | { kind: 'reopen'; number: number; url: string }
  | { kind: 'label' | 'unlabel'; number: number; url: string; label: string }
  | { kind: 'comment'; number: number; url: string; body: string };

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
    ...snapshot.issues.flatMap(issue => [
      ...(changed.get(issue.number)?.changes ?? []),
      ...setStatus(
        { number: issue.number, url: issue.url, itemId: issue.card?.itemId },
        issue.card,
        statusOf(issue.number)
      ),
    ]),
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
