// What the sync knows about the repo and the board at the start of a run. The shell reads it from
// GitHub; the planner turns it into changes without any I/O of its own.
import type { IssueStatus } from './issueStatus';

/** The board's Statuses, least to most advanced. */
export const boardStatuses = [
  'Not done',
  'Backlog',
  'Ready',
  'In progress',
  'In review',
  'Done',
] as const;

export type BoardStatus = (typeof boardStatuses)[number];

/** The last time anyone set a card's Status: a person's drag, a built-in rule or the sync's App. */
export type StatusChange = { actor: string | undefined; at: string };

export type Card = {
  itemId: string;
  status: BoardStatus | undefined;
  lastChange: StatusChange | undefined;
  /** When the sync's App last set the Status, or undefined if it never has. */
  lastSyncAt: string | undefined;
};

export type LinkedPullRequest = {
  number: number;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  isDraft: boolean;
  closedAt: string | null;
};

/** The last time an issue was reopened, by whom, and how it had been closed until then. */
export type Reopening = { actor: string | undefined; at: string; closedAs: string | null };

/**
 * The issue's own status, or undefined for none, and when it was last changed, if the run can tell.
 * GitHub records no event for a status change, so the run can tell only while the change is the
 * latest thing to happen to the issue, or when the status came from closing or reopening it.
 */
export type IssueStatusRead = { name: IssueStatus | undefined; changedAt: string | undefined };

export type IssueSnapshot = {
  number: number;
  /** The issue's node id, which GraphQL mutations name it by. */
  id: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  stateReason: string | null;
  labels: string[];
  parent: number | null;
  subIssues: { number: number; state: 'OPEN' | 'CLOSED' }[];
  pullRequests: LinkedPullRequest[];
  closedAt: string | null;
  lastReopen: Reopening | undefined;
  /** When the `revived` label was last added. Linked PRs closed before then don't count. */
  revivedAt: string | null;
  /**
   * Whether the run read the issue only because another's Status depends on it: an open sub-issue,
   * not an issue the run is about or one's parent. The sync doesn't add such an issue to the board.
   */
  readForFamily: boolean;
  /** The issue's card on this board, or undefined when it isn't on the board yet. */
  card: Card | undefined;
  /** The issue's own status, or undefined when the repo has no issue statuses. */
  issueStatus: IssueStatusRead | undefined;
};

/** A card on the board that isn't an issue yet. */
export type DraftCard = { title: string; card: Card };

export type Snapshot = { issues: IssueSnapshot[]; drafts: DraftCard[] };
