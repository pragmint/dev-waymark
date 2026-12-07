import type { IssueSnapshot } from './boardSnapshot';
import { movesManually, revivedLabel } from './boardConstants';
import {
  byPerson,
  closedAsNotDone,
  closedPullRequests,
  dragOf,
  openSubIssues,
} from './boardStatus';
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
  if (finishedBySubIssues(issue)) {
    return {
      issue: { ...issue, state: 'CLOSED', stateReason: 'COMPLETED' },
      changes: [{ kind: 'close', number: issue.number, url: issue.url, reason: 'completed' }],
    };
  }
  const reviver = reviverOf(issue);
  if (reviver !== undefined) {
    return revive(issue, reviver);
  }
  if (droppedByDrag(issue)) {
    return {
      issue: { ...issue, state: 'CLOSED', stateReason: 'NOT_PLANNED' },
      changes: [{ kind: 'close', number: issue.number, url: issue.url, reason: 'not planned' }],
    };
  }
  return { issue, changes: [] };
}

/** Rule 4: an open issue a person dragged to Not done since it was last reopened or revived. */
function droppedByDrag(issue: IssueSnapshot): boolean {
  const drag = dragOf(issue);
  return (
    issue.state === 'OPEN' &&
    drag?.to === 'Not done' &&
    after(drag.at, issue.lastReopen?.at ?? null) &&
    after(drag.at, issue.revivedAt)
  );
}

/**
 * Who revives an issue: a person reopening it after it was closed as not planned or duplicate, or
 * moving it out of Not done after whatever put it there, by its card or its issue status. A reopen
 * counts only once the sync has set the card and only if it came after that, so reopens from before
 * the sync never revive. `by` is undefined when GitHub doesn't say who: for an issue status change.
 */
function reviverOf(issue: IssueSnapshot): { by: string | undefined } | undefined {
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
    return { by: reopening.actor };
  }
  const drag = dragOf(issue);
  if (drag === undefined || drag.to === 'Not done') {
    return undefined;
  }
  const notDoneSince = notDoneSinceOf(issue);
  return notDoneSince !== undefined && after(drag.at, notDoneSince) ? { by: drag.by } : undefined;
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
  reviver: { by: string | undefined }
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
      {
        kind: 'comment',
        number,
        url,
        body:
          reviver.by === undefined ? 'Revived from its issue status' : `Revived by @${reviver.by}`,
      },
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

/**
 * The other half of the sub-issue revival: a completed issue the sync reopened because sub-issues
 * were still open is finished once they've all closed, so it closes as completed again. Not when a
 * person has reopened or dragged it since, or when the sync reopened it to revive it from Not done.
 */
function finishedBySubIssues(issue: IssueSnapshot): boolean {
  const reopening = issue.lastReopen;
  const drag = dragOf(issue);
  return (
    issue.state === 'OPEN' &&
    issue.subIssues.length > 0 &&
    openSubIssues(issue).length === 0 &&
    reopening !== undefined &&
    !byPerson(reopening.actor) &&
    !closedAsNotDone({ stateReason: reopening.closedAs }) &&
    (drag === undefined || !after(drag.at, reopening.at))
  );
}

/** Whether `time` is later than `than`, or `than` never happened. ISO times compare as strings. */
function after(time: string, than: string | null): boolean {
  return than === null || time > than;
}
