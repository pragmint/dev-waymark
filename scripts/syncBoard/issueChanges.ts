import type { IssueSnapshot, StatusChange } from './boardSnapshot';
import { movesManually, revivedLabel } from './boardConstants';
import { byPerson, closedAsNotDone, closedPullRequests, openSubIssues } from './boardStatus';
import type { PlannedChange } from './planBoard';

/**
 * The changes the sync makes to an issue itself, from its sub-issues and from people's drags, and
 * the issue as the Status rules should see it once they're made.
 */
export function issueChanges(issue: IssueSnapshot): {
  issue: IssueSnapshot;
  changes: PlannedChange[];
} {
  if (issue.labels.includes(movesManually)) {
    return { issue, changes: [] };
  }
  if (revivedBySubIssues(issue)) {
    return reviveForSubIssues(issue);
  }
  const reviver = reviverOf(issue);
  if (reviver !== undefined) {
    return revive(issue, reviver);
  }
  if (droppedByDrag(issue)) {
    return {
      issue: { ...issue, state: 'CLOSED', stateReason: 'NOT_PLANNED' },
      changes: [{ kind: 'close', number: issue.number, url: issue.url }],
    };
  }
  return { issue, changes: [] };
}

/** A person's drag: the card's last Status change, when someone other than the App made it. */
function dragOf(issue: IssueSnapshot): (StatusChange & { actor: string }) | undefined {
  const lastChange = issue.card?.lastChange;
  return lastChange !== undefined && byPerson(lastChange.actor)
    ? { ...lastChange, actor: lastChange.actor }
    : undefined;
}

/** Rule 4: an open issue a person dragged to Not done since it was last reopened or revived. */
function droppedByDrag(issue: IssueSnapshot): boolean {
  const drag = dragOf(issue);
  return (
    issue.state === 'OPEN' &&
    issue.card?.status === 'Not done' &&
    drag !== undefined &&
    after(drag.at, issue.lastReopen?.at ?? null) &&
    after(drag.at, issue.revivedAt)
  );
}

/**
 * The person reviving an issue: reopening it after it was closed as not planned or duplicate, or
 * dragging it out of Not done after whatever put it there. A reopen counts only once the sync has
 * set the card and only if it came after that, so reopens from before the sync never revive.
 */
function reviverOf(issue: IssueSnapshot): string | undefined {
  const reopening = issue.lastReopen;
  const lastSyncAt = issue.card?.lastSyncAt;
  if (
    issue.state === 'OPEN' &&
    reopening !== undefined &&
    byPerson(reopening.actor) &&
    closedAsNotDone({ stateReason: reopening.closedAs }) &&
    after(reopening.at, issue.revivedAt) &&
    lastSyncAt !== undefined &&
    after(reopening.at, lastSyncAt)
  ) {
    return reopening.actor;
  }
  const drag = dragOf(issue);
  if (drag === undefined || issue.card?.status === 'Not done') {
    return undefined;
  }
  const notDoneSince = notDoneSinceOf(issue);
  return notDoneSince !== undefined && after(drag.at, notDoneSince) ? drag.actor : undefined;
}

/**
 * When the rules started putting the issue at Not done for a reason a revival undoes: its close as
 * not planned or duplicate (rule 2), or its last linked PR closed unmerged (rule 8). Undefined when
 * neither puts it there.
 */
function notDoneSinceOf(issue: IssueSnapshot): string | null | undefined {
  if (issue.state === 'CLOSED') {
    return closedAsNotDone(issue) ? issue.closedAt : undefined;
  }
  const closed = closedPullRequests(issue);
  const decidedEarlier =
    issue.pullRequests.some(pullRequest => pullRequest.state === 'OPEN') ||
    openSubIssues(issue).length > 0;
  if (decidedEarlier || closed.length === 0) {
    return undefined;
  }
  return closed
    .map(pullRequest => pullRequest.closedAt ?? '')
    .reduce((latest, closedAt) => (closedAt > latest ? closedAt : latest));
}

/**
 * Reopens the issue, labels it `revived` and says who revived it. The linked PRs closed so far were
 * closed before the revival, so the rules no longer count them.
 */
function revive(
  issue: IssueSnapshot,
  reviver: string
): { issue: IssueSnapshot; changes: PlannedChange[] } {
  const { number, url } = issue;
  return {
    issue: {
      ...issue,
      state: 'OPEN',
      stateReason: null,
      pullRequests: issue.pullRequests.filter(pullRequest => pullRequest.state !== 'CLOSED'),
    },
    changes: [
      ...(issue.state === 'CLOSED' ? [{ kind: 'reopen' as const, number, url }] : []),
      ...(issue.labels.includes(revivedLabel)
        ? [{ kind: 'unlabel' as const, number, url, label: revivedLabel }]
        : []),
      { kind: 'label', number, url, label: revivedLabel },
      { kind: 'comment', number, url, body: `Revived by @${reviver}` },
    ],
  };
}

/**
 * JTSC's sub-issue revival: an issue closed as completed with open sub-issues isn't finished, so it
 * reopens. One closed as not planned or duplicate stays Not done.
 */
function revivedBySubIssues(issue: IssueSnapshot): boolean {
  return issue.state === 'CLOSED' && !closedAsNotDone(issue) && openSubIssues(issue).length > 0;
}

function reviveForSubIssues(issue: IssueSnapshot): {
  issue: IssueSnapshot;
  changes: PlannedChange[];
} {
  const subIssues = openSubIssues(issue)
    .map(number => `#${number}`)
    .join(', ');
  return {
    issue: { ...issue, state: 'OPEN', stateReason: null },
    changes: [
      { kind: 'reopen', number: issue.number, url: issue.url },
      {
        kind: 'comment',
        number: issue.number,
        url: issue.url,
        body: `Revived because these sub-issues are still open: ${subIssues}.`,
      },
    ],
  };
}

/** Whether `time` is later than `than`, or `than` never happened. ISO times compare as strings. */
function after(time: string, than: string | null): boolean {
  return than === null || time > than;
}
