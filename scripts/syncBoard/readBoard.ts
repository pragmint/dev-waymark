import { z } from 'zod';
import {
  boardStatuses,
  type BoardStatus,
  type Card,
  type DraftCard,
  type IssueSnapshot,
  type Reopening,
  type StatusChange,
} from './boardSnapshot';
import { boardNumber, repository, repositorySlug, revivedLabel } from './boardConstants';
import { byPerson, openSubIssues } from './boardStatus';
import type { Gh } from './gh';
import { issueStatuses, type IssueStatus } from './issueStatus';

/**
 * The board's ids, and the repo's issue status ids, looked up by name each run so nothing hard-codes
 * them. `issueStatusIds` is undefined when the repo has no issue statuses, and the sync leaves them.
 */
export type Board = {
  id: string;
  statusField: string;
  options: Record<BoardStatus, string>;
  issueStatusIds: Record<IssueStatus, string> | undefined;
};

const BoardSchema = z.object({
  id: z.string(),
  field: z.object({
    id: z.string(),
    options: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
});

const boardQuery = `query{organization(login:"${repository.owner}"){projectV2(number:${boardNumber}){
  id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}
}}}`;

export async function readBoard(gh: Gh): Promise<Board> {
  const board = BoardSchema.parse(
    JSON.parse(
      await gh([
        'api',
        'graphql',
        '-f',
        `query=${boardQuery}`,
        '--jq',
        '.data.organization.projectV2',
      ])
    )
  );
  const optionId = (status: BoardStatus) => {
    const option = board.field.options.find(each => each.name === status);
    if (option === undefined) {
      throw new Error(`The board's Status field has no ${status} option`);
    }
    return option.id;
  };
  const options = z
    .record(z.enum(boardStatuses), z.string())
    .parse(Object.fromEntries(boardStatuses.map(status => [status, optionId(status)])));
  return {
    id: board.id,
    statusField: board.field.id,
    options,
    issueStatusIds: await readIssueStatusIds(gh),
  };
}

const PlanningStatusesSchema = z
  .object({ nodes: z.array(z.object({ id: z.string(), name: z.string() })) })
  .nullable();

const planningStatusesQuery = `query{repository(owner:"${repository.owner}",name:"${repository.name}"){
  planningStatuses(first:20){nodes{id name}}
}}`;

async function readIssueStatusIds(gh: Gh): Promise<Record<IssueStatus, string> | undefined> {
  const statuses = PlanningStatusesSchema.parse(
    JSON.parse(
      await gh([
        'api',
        'graphql',
        '-f',
        `query=${planningStatusesQuery}`,
        '--jq',
        '.data.repository.planningStatuses',
      ])
    )
  );
  if (statuses === null || statuses.nodes.length === 0) {
    return undefined;
  }
  const statusId = (status: IssueStatus) => {
    const found = statuses.nodes.find(each => each.name === status);
    if (found === undefined) {
      throw new Error(`The repo has no ${status} issue status`);
    }
    return found.id;
  };
  return z
    .record(z.enum(issueStatuses), z.string())
    .parse(Object.fromEntries(issueStatuses.map(status => [status, statusId(status)])));
}

const ItemListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      status: z.string().optional(),
      content: z.object({
        type: z.string(),
        number: z.number().optional(),
        repository: z.string().optional(),
        title: z.string().optional(),
      }),
    })
  ),
});

/** Every dev-waymark issue on the board, by number, and every draft card. */
export async function readBoardItems(gh: Gh): Promise<{ issues: number[]; drafts: DraftCard[] }> {
  const { items } = ItemListSchema.parse(
    JSON.parse(
      await gh([
        'project',
        'item-list',
        String(boardNumber),
        '--owner',
        repository.owner,
        '--limit',
        '1000',
        '--format',
        'json',
      ])
    )
  );
  return {
    issues: items.flatMap(item =>
      item.content.type === 'Issue' &&
      item.content.repository === repositorySlug &&
      item.content.number
        ? [item.content.number]
        : []
    ),
    drafts: readDrafts(items.filter(item => item.content.type === 'DraftIssue')),
  };
}

type Item = z.infer<typeof ItemListSchema>['items'][number];

/**
 * The draft cards. A draft has no timeline, and its Status value names only who first set it, not
 * who last moved it, so a draft card has no last change: its rules don't need one.
 */
function readDrafts(items: Item[]): DraftCard[] {
  return items.map(item => ({
    title: item.content.title ?? '',
    card: cardFrom(item.id, asStatus(item.status), []),
  }));
}

const PullRequestSchema = z.object({
  closingIssuesReferences: z.array(z.object({ number: z.number() })),
});

/** The issues a pull request closes. */
export async function readPullRequestIssues(gh: Gh, number: number): Promise<number[]> {
  const pullRequest = PullRequestSchema.parse(
    JSON.parse(
      await gh([
        'pr',
        'view',
        String(number),
        '--repo',
        repositorySlug,
        '--json',
        'closingIssuesReferences',
      ])
    )
  );
  return pullRequest.closingIssuesReferences.map(issue => issue.number);
}

const IssueSchema = z.object({
  number: z.number(),
  id: z.string(),
  url: z.string(),
  updatedAt: z.string(),
  lastEditedAt: z.string().nullable(),
  status: z.object({ name: z.string() }).nullable(),
  timeline: z.object({ updatedAt: z.string() }),
  state: z.enum(['OPEN', 'CLOSED']),
  stateReason: z.string().nullable(),
  closedAt: z.string().nullable(),
  parent: z.object({ number: z.number() }).nullable(),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }),
  subIssues: z.object({
    nodes: z.array(z.object({ number: z.number(), state: z.enum(['OPEN', 'CLOSED']) })),
  }),
  closedByPullRequestsReferences: z.object({
    nodes: z.array(
      z.object({
        number: z.number(),
        state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
        isDraft: z.boolean(),
        closedAt: z.string().nullable(),
      })
    ),
  }),
  projectItems: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        project: z.object({ id: z.string() }),
        fieldValueByName: z.object({ name: z.string().optional() }).nullable(),
      })
    ),
  }),
  timelineItems: z.object({
    nodes: z.array(
      z.object({
        actor: z.object({ login: z.string() }).nullable().optional(),
        createdAt: z.string().optional(),
        project: z.object({ id: z.string() }).nullable().optional(),
      })
    ),
  }),
  stateChanges: z.object({
    nodes: z.array(
      z.discriminatedUnion('__typename', [
        z.object({
          __typename: z.literal('ClosedEvent'),
          createdAt: z.string(),
          stateReason: z.string().nullable(),
          closer: z.object({ __typename: z.string() }).nullable().optional(),
        }),
        z.object({
          __typename: z.literal('ReopenedEvent'),
          createdAt: z.string(),
          actor: z.object({ login: z.string() }).nullable(),
        }),
      ])
    ),
  }),
  labelEvents: z.object({
    nodes: z.array(z.object({ createdAt: z.string(), label: z.object({ name: z.string() }) })),
  }),
});

type RawIssue = z.infer<typeof IssueSchema>;

const issueQuery = `query($number:Int!){repository(owner:"${repository.owner}",name:"${repository.name}"){issue(number:$number){
  number id url updatedAt lastEditedAt status{name} timeline:timelineItems(last:1){updatedAt}
  state stateReason closedAt parent{number} labels(first:50){nodes{name}}
  subIssues(first:100){nodes{number state}}
  closedByPullRequestsReferences(first:50,includeClosedPrs:true){nodes{number state isDraft closedAt}}
  projectItems(first:20){nodes{id project{id} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}
  timelineItems(last:50,itemTypes:[PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]){nodes{... on ProjectV2ItemStatusChangedEvent{actor{login} createdAt project{id}}}}
  stateChanges:timelineItems(last:20,itemTypes:[CLOSED_EVENT,REOPENED_EVENT]){nodes{__typename
    ... on ClosedEvent{createdAt stateReason closer{__typename}} ... on ReopenedEvent{createdAt actor{login}}}}
  labelEvents:timelineItems(last:100,itemTypes:[LABELED_EVENT]){nodes{... on LabeledEvent{createdAt label{name}}}}
}}}`;

/**
 * Reads the given issues and the family the rules need: each one's parent, up to the top, then the
 * open sub-issues of all of those, down to the bottom. The sub-issues are marked as read for their
 * family, so the sync doesn't add them to the board.
 */
export async function readIssues(
  gh: Gh,
  board: Board,
  numbers: number[]
): Promise<IssueSnapshot[]> {
  const read = new Map<number, IssueSnapshot>();
  const readFrom = async (
    start: number[],
    readForFamily: boolean,
    next: (issue: IssueSnapshot) => number[]
  ) => {
    const queue = [...start];
    for (let number = queue.shift(); number !== undefined; number = queue.shift()) {
      if (read.has(number)) {
        continue;
      }
      const issue = { ...snapshotOf(await readIssue(gh, number), board), readForFamily };
      read.set(number, issue);
      queue.push(...next(issue));
    }
  };
  await readFrom(numbers, false, issue => (issue.parent === null ? [] : [issue.parent]));
  await readFrom([...read.values()].flatMap(openSubIssues), true, openSubIssues);
  return [...read.values()];
}

async function readIssue(gh: Gh, number: number): Promise<RawIssue> {
  return IssueSchema.parse(
    JSON.parse(
      await gh([
        'api',
        'graphql',
        '-F',
        `number=${number}`,
        '-f',
        `query=${issueQuery}`,
        '--jq',
        '.data.repository.issue',
      ])
    )
  );
}

function snapshotOf(issue: RawIssue, board: Board): Omit<IssueSnapshot, 'readForFamily'> {
  const lastReopen = lastReopenOf(issue);
  return {
    number: issue.number,
    id: issue.id,
    url: issue.url,
    state: issue.state,
    stateReason: issue.stateReason,
    labels: issue.labels.nodes.map(label => label.name),
    parent: issue.parent?.number ?? null,
    subIssues: issue.subIssues.nodes,
    pullRequests: issue.closedByPullRequestsReferences.nodes,
    closedAt: issue.closedAt,
    lastReopen,
    revivedAt:
      issue.labelEvents.nodes.filter(event => event.label.name === revivedLabel).at(-1)
        ?.createdAt ?? null,
    card: cardOf(issue, board),
    issueStatus:
      board.issueStatusIds === undefined
        ? undefined
        : {
            name: issueStatuses.find(status => status === issue.status?.name),
            changedAt: issueStatusChangedAt(issue, lastReopen),
          },
  };
}

/**
 * When the issue's status last changed, as far as the run can tell. GitHub records no event for a
 * status change, and a card's moves don't touch the issue's `updatedAt`, so an issue updated after
 * anything on its timeline and after its last edit had its status changed then. Closing or
 * reopening an issue sets its status too, except a close by a merged PR or a commit: nobody chose
 * that status, so it doesn't move a `moves-manually` card.
 */
function issueStatusChangedAt(issue: RawIssue, lastReopen: Reopening | undefined) {
  const setAlone = [issue.timeline.updatedAt, issue.lastEditedAt].every(
    time => time === null || issue.updatedAt > time
  );
  const stateChangedAt =
    issue.state === 'CLOSED' ? (closedByHand(issue) ? issue.closedAt : null) : lastReopen?.at;
  return [setAlone ? issue.updatedAt : undefined, stateChangedAt ?? undefined]
    .filter(time => time !== undefined)
    .sort()
    .at(-1);
}

/** Whether the issue's last close came from a person rather than a merged PR or a commit. */
function closedByHand(issue: RawIssue): boolean {
  const closing = issue.stateChanges.nodes.findLast(event => event.__typename === 'ClosedEvent');
  const closer = closing?.__typename === 'ClosedEvent' ? closing.closer?.__typename : undefined;
  return closer !== 'PullRequest' && closer !== 'Commit';
}

/** The issue's last reopening, with the reason it had been closed until then. */
function lastReopenOf(issue: RawIssue): Reopening | undefined {
  const events = issue.stateChanges.nodes;
  const index = events.findLastIndex(event => event.__typename === 'ReopenedEvent');
  const reopening = events[index];
  if (reopening?.__typename !== 'ReopenedEvent') {
    return undefined;
  }
  const closing = events.slice(0, index).findLast(event => event.__typename === 'ClosedEvent');
  return {
    actor: reopening.actor?.login,
    at: reopening.createdAt,
    closedAs: closing?.__typename === 'ClosedEvent' ? closing.stateReason : null,
  };
}

function cardOf(issue: RawIssue, board: Board): Card | undefined {
  const item = issue.projectItems.nodes.find(each => each.project.id === board.id);
  if (item === undefined) {
    return undefined;
  }
  const changes = issue.timelineItems.nodes.flatMap(event =>
    event.project?.id === board.id && event.createdAt !== undefined
      ? [{ actor: event.actor?.login, at: event.createdAt }]
      : []
  );
  return cardFrom(item.id, asStatus(item.fieldValueByName?.name), changes);
}

/** A card from its Status changes, oldest first: the last one, and the App's last one. */
function cardFrom(itemId: string, status: BoardStatus | undefined, changes: StatusChange[]): Card {
  return {
    itemId,
    status,
    lastChange: changes.at(-1),
    lastSyncAt: changes.findLast(change => change.actor !== undefined && !byPerson(change.actor))
      ?.at,
  };
}

function asStatus(name: string | undefined): BoardStatus | undefined {
  return boardStatuses.find(status => status === name);
}
