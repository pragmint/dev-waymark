import type { Golden, GoldenRecord } from './golden';
import { PULL, dateOf, latest, numberOf, textOf, windowsOf } from './golden';
import type { RawTable, Row } from './rawTable';
import {
  DLT_COLUMNS,
  EXTRACT_AT,
  addSeconds,
  between,
  isoSeconds,
  loadId,
  rawRow,
} from './rawTable';
import { nodeId, rng, sha } from './random';

// Raw GitHub, shaped as the REST API returns it (the template's sources/github.py keeps nested
// objects as JSON text and slims `head`/`base` to ref, sha and repo):
//
//   github_pulls         GET /repos/{repo}/pulls                   the pull list
//   github_pull_details  GET /repos/{repo}/pulls/{n}               additions, deletions, counts
//   github_pull_commits  GET /repos/{repo}/pulls/{n}/commits       dates under commit.author
//   github_reviews       GraphQL reviews, flattened as github.py does, with each review's body
//   github_pull_events   GET /repos/{repo}/issues/{n}/timeline     drafts, readies, closes
//
// The child tables carry their pull request as pull_id, pull_number and repo, the way
// github_reviews already does. Release PRs into main exist only here: a pull request reached main
// when the release PR whose commits hold its merge commit merged.

const API = 'https://api.github.com';
const WEB = 'https://github.com';
const LOAD = loadId(600);

type State = 'OPEN' | 'CLOSED' | 'MERGED';

/** A golden pull request with what its raw records need. */
type Pull = {
  record: GoldenRecord;
  repo: string;
  number: number;
  id: number;
  creator: string;
  created: Date;
  resolved: Date | undefined;
  state: State;
  headRef: string;
  baseRef: string;
  mergeSha: string;
};

export function githubUser(login: string): Row {
  const id = 1_000_000 + rng(`user:${login}`).int(0, 8_999_999);
  return {
    login,
    id,
    node_id: nodeId('U', login),
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    gravatar_id: '',
    url: `${API}/users/${login}`,
    html_url: `${WEB}/${login}`,
    type: 'User',
    site_admin: false,
  };
}

function toPull(record: GoldenRecord): Pull {
  const repo = textOf(record, 'repo') ?? 'ExampleOrg/unknown';
  const number = numberOf(record, 'pr_number');
  const creator = textOf(record, 'creator') ?? 'dev-001';
  return {
    record,
    repo,
    number,
    id: 900_000_000 + record.id,
    creator,
    created: dateOf(record, 'created_at') ?? EXTRACT_AT,
    resolved: dateOf(record, 'resolved_at'),
    state: (textOf(record, 'state') ?? 'OPEN') as State,
    headRef: textOf(record, 'branch') ?? `${creator}/patch-${number}`,
    baseRef: textOf(record, 'target_branch') ?? 'main',
    mergeSha: sha(`${repo}#${number}:merge`),
  };
}

type PullFields = {
  repo: string;
  number: number;
  id: number;
  title: string;
  body: string | null;
  user: string;
  created: Date;
  updated: Date;
  closed: Date | undefined;
  merged: Date | undefined;
  draft: boolean;
  head: { ref: string; sha: string };
  base: { ref: string; sha: string };
  mergeSha: string;
};

function pullUrls(repo: string, number: number, headSha: string): Row {
  const url = `${API}/repos/${repo}/pulls/${number}`;
  const issue = `${API}/repos/${repo}/issues/${number}`;
  return {
    url,
    html_url: `${WEB}/${repo}/pull/${number}`,
    diff_url: `${WEB}/${repo}/pull/${number}.diff`,
    patch_url: `${WEB}/${repo}/pull/${number}.patch`,
    issue_url: issue,
    commits_url: `${url}/commits`,
    review_comments_url: `${url}/comments`,
    review_comment_url: `${API}/repos/${repo}/pulls/comments{/number}`,
    comments_url: `${issue}/comments`,
    statuses_url: `${API}/repos/${repo}/statuses/${headSha}`,
  };
}

function pullLinks(repo: string, number: number, headSha: string): string {
  const urls = pullUrls(repo, number, headSha);
  const href = (key: string) => ({ href: urls[key] });
  return JSON.stringify({
    self: href('url'),
    html: href('html_url'),
    issue: href('issue_url'),
    comments: href('comments_url'),
    review_comments: href('review_comments_url'),
    review_comment: href('review_comment_url'),
    commits: href('commits_url'),
    statuses: href('statuses_url'),
  });
}

function pullRow(p: PullFields): Row {
  const urls = pullUrls(p.repo, p.number, p.head.sha);
  return rawRow('github_pulls', `${p.repo}#${p.number}`, LOAD, {
    title: p.title,
    body: p.body,
    created_at: isoSeconds(p.created),
    updated_at: isoSeconds(p.updated),
    closed_at: p.closed ? isoSeconds(p.closed) : null,
    merged_at: p.merged ? isoSeconds(p.merged) : null,
    url: urls.url,
    id: p.id,
    node_id: nodeId('PR', `${p.repo}#${p.number}`),
    html_url: urls.html_url,
    diff_url: urls.diff_url,
    patch_url: urls.patch_url,
    issue_url: urls.issue_url,
    number: p.number,
    state: p.closed ? 'closed' : 'open',
    locked: false,
    user: JSON.stringify(githubUser(p.user)),
    merge_commit_sha: p.mergeSha,
    assignees: '[]',
    requested_reviewers: '[]',
    requested_teams: '[]',
    labels: '[]',
    draft: p.draft,
    commits_url: urls.commits_url,
    review_comments_url: urls.review_comments_url,
    review_comment_url: urls.review_comment_url,
    comments_url: urls.comments_url,
    statuses_url: urls.statuses_url,
    head: JSON.stringify({ ...p.head, repo: p.repo }),
    base: JSON.stringify({ ...p.base, repo: p.repo }),
    _links: pullLinks(p.repo, p.number, p.head.sha),
    author_association: 'MEMBER',
    assignee: null,
    milestone: null,
  });
}

// ── Commits ──────────────────────────────────────────────────────────────────────────────────────

type Commit = { sha: string; at: Date; message: string; parents: string[] };

function commitRow(pull: { repo: string; number: number; id: number }, author: string, c: Commit) {
  const url = `${API}/repos/${pull.repo}/commits/${c.sha}`;
  const identity = { name: author.replace(/^dev-/, 'Dev '), email: `${author}@example.com` };
  return rawRow('github_pull_commits', `${pull.repo}#${pull.number}:${c.sha}`, LOAD, {
    sha: c.sha,
    node_id: nodeId('C', c.sha),
    url,
    html_url: `${WEB}/${pull.repo}/commit/${c.sha}`,
    comments_url: `${url}/comments`,
    commit: JSON.stringify({
      url: `${API}/repos/${pull.repo}/git/commits/${c.sha}`,
      author: { ...identity, date: isoSeconds(c.at) },
      committer: { ...identity, date: isoSeconds(c.at) },
      message: c.message,
      comment_count: 0,
      tree: { sha: sha(`tree:${c.sha}`), url: `${API}/repos/${pull.repo}/git/trees/${c.sha}` },
      verification: {
        verified: false,
        reason: 'unsigned',
        signature: null,
        payload: null,
        verified_at: null,
      },
    }),
    author: JSON.stringify(githubUser(author)),
    committer: JSON.stringify(githubUser(author)),
    parents: JSON.stringify(
      c.parents.map(parent => ({
        sha: parent,
        url: `${API}/repos/${pull.repo}/commits/${parent}`,
        html_url: `${WEB}/${pull.repo}/commit/${parent}`,
      }))
    ),
    pull_id: pull.id,
    pull_number: pull.number,
    repo: pull.repo,
  });
}

const COMMIT_MESSAGES = ['Fix review comments', 'Add tests', 'Tidy up', 'Handle edge case', 'WIP'];

/** A pull request's commits: the first at its golden first commit, the rest in its dev windows. */
function commitsOf(pull: Pull): Commit[] {
  const random = rng(`commits:${pull.record.id}`);
  const first = dateOf(pull.record, 'first_commit_at') ?? pull.created;
  const windows = windowsOf(pull.record, 'dev_windows');
  const spans = windows.length > 0 ? windows : [[first, pull.created] as [Date, Date]];
  const times = [first];
  for (let i = random.int(0, 4); i > 0; i--) {
    const [start, end] = random.pick(spans);
    times.push(start < first ? first : between(start, end, random.next()));
  }
  times.sort((a, b) => a.getTime() - b.getTime());
  let parent = sha(`${pull.repo}:${pull.baseRef}:${pull.number}`);
  return times.map((at, i) => {
    const commitSha = sha(`${pull.repo}#${pull.number}:commit:${i}`);
    const message = i === 0 ? pull.headRef : random.pick(COMMIT_MESSAGES);
    const commit = { sha: commitSha, at, message, parents: [parent] };
    parent = commitSha;
    return commit;
  });
}

// ── Reviews ──────────────────────────────────────────────────────────────────────────────────────

const REVIEW_BODIES = [
  'Looks good, one question inline.',
  'Can we add a test for the empty case?',
  'Nit: naming.',
  'This needs a migration note.',
  'LGTM after the inline fix.',
];

type Review = { at: Date; author: string; state: string; body: string };

function reviewerAt(pull: Pull, i: number, count: number, people: string[]): string {
  const first = textOf(pull.record, 'first_reviewer') ?? 'dev-002';
  const last = textOf(pull.record, 'last_reviewer') ?? first;
  if (i === 0) return first;
  if (i === count - 1) return last;
  const others = people.filter(p => p !== pull.creator);
  return rng(`reviewer:${pull.record.id}:${i}`).pick([first, last, ...others.slice(0, 3)]);
}

function reviewState(pull: Pull, i: number, count: number): string {
  if (i === count - 1 && pull.state === 'MERGED') return 'APPROVED';
  const roll = rng(`review-state:${pull.record.id}:${i}`).next();
  if (roll < 0.15) return 'APPROVED';
  return roll < 0.25 ? 'CHANGES_REQUESTED' : 'COMMENTED';
}

/** The number of reviews with a body; the rest of the worded comments are review comments. */
export function reviewsWithBody(record: GoldenRecord): number {
  return Math.min(numberOf(record, 'worded_comment_count'), numberOf(record, 'review_count'));
}

function reviewsOf(pull: Pull, people: string[]): Review[] {
  const count = numberOf(pull.record, 'review_count');
  const first = dateOf(pull.record, 'first_review_at');
  const last = dateOf(pull.record, 'last_review_at') ?? first;
  if (count === 0 || !first || !last) return [];
  const worded = reviewsWithBody(pull.record);
  return Array.from({ length: count }, (_, i) => ({
    at: count === 1 ? first : between(first, last, i / (count - 1)),
    author: reviewerAt(pull, i, count, people),
    state: reviewState(pull, i, count),
    body: i < worded ? rng(`review-body:${pull.record.id}:${i}`).pick(REVIEW_BODIES) : '',
  }));
}

// ── Timeline events ──────────────────────────────────────────────────────────────────────────────

type Event = { event: string; at: Date; actor: string; commitId?: string };

/**
 * Draft and ready events matching the golden draft fields: a pull request opened as a draft
 * counts as set to draft once, its first ready event is ready_for_review_at, and each later
 * draft is a convert_to_draft, readied again at last_ready_at when there's a later ready. The
 * timeline has no event for opening as a draft, so one never readied shows only as `draft`.
 */
function draftEvents(pull: Pull): Event[] {
  const times = numberOf(pull.record, 'times_set_to_draft');
  const lastReady =
    dateOf(pull.record, 'last_ready_at') ?? dateOf(pull.record, 'ready_for_review_at');
  // A draft readied once has a last ready time but sometimes no first one.
  const ready = dateOf(pull.record, 'ready_for_review_at') ?? lastReady;
  const openedAsDraft = times > 0 && (!ready || ready > pull.created);
  const opening: Event[] =
    openedAsDraft && ready ? [{ event: 'ready_for_review', at: ready, actor: pull.creator }] : [];
  const start = ready ?? pull.created;
  const redrafts = times - (openedAsDraft ? 1 : 0);
  // Readied again later: each redraft is readied, the last at last_ready_at. Otherwise the
  // redrafts come after the last ready and the pull request stays a draft.
  const span: [Date, Date] =
    lastReady && lastReady > start
      ? [start, lastReady]
      : [lastReady ?? pull.created, pull.resolved ?? EXTRACT_AT];
  return [
    ...opening,
    ...redraftEvents(pull, redrafts, span, lastReady !== undefined && lastReady > start),
  ];
}

function redraftEvents(pull: Pull, count: number, span: [Date, Date], readied: boolean): Event[] {
  const [from, to] = span;
  return Array.from({ length: count }, (_, i): Event[] => {
    const draft = {
      event: 'convert_to_draft',
      at: between(from, to, (2 * i + 1) / (2 * count)),
      actor: pull.creator,
    };
    const readyAt = between(from, to, (2 * i + 2) / (2 * count));
    const lastUnreadied = !readied && i === count - 1;
    return lastUnreadied
      ? [draft]
      : [draft, { event: 'ready_for_review', at: readyAt, actor: pull.creator }];
  }).flat();
}

function closingEvents(pull: Pull, headSha: string): Event[] {
  const closer = textOf(pull.record, 'last_reviewer') ?? pull.creator;
  const reopenings = windowsOf(pull.record, 'windows_resolved_to_reopened').flatMap(
    ([closed, reopened]) => [
      { event: 'closed', at: closed, actor: pull.creator },
      { event: 'reopened', at: reopened, actor: pull.creator },
    ]
  );
  if (!pull.resolved) return reopenings;
  const merged: Event[] =
    pull.state === 'MERGED'
      ? [{ event: 'merged', at: pull.resolved, actor: closer, commitId: headSha }]
      : [];
  return [...reopenings, ...merged, { event: 'closed', at: pull.resolved, actor: closer }];
}

function eventRow(pull: Pull, e: Event, i: number): Row {
  const id = 7_000_000_000 + pull.record.id * 32 + i;
  return rawRow('github_pull_events', `${pull.repo}#${pull.number}:${i}`, LOAD, {
    id,
    node_id: nodeId('E', String(id)),
    url: `${API}/repos/${pull.repo}/issues/events/${id}`,
    actor: JSON.stringify(githubUser(e.actor)),
    event: e.event,
    commit_id: e.commitId ?? null,
    commit_url: e.commitId ? `${API}/repos/${pull.repo}/commits/${e.commitId}` : null,
    created_at: isoSeconds(e.at),
    performed_via_github_app: null,
    pull_id: pull.id,
    pull_number: pull.number,
    repo: pull.repo,
  });
}

// ── Assembling a pull request ────────────────────────────────────────────────────────────────────

function titleOf(pull: Pull): string {
  return textOf(pull.record, 'title') ?? pull.headRef.replace(/[/_-]+/g, ' ');
}

function bodyOf(pull: Pull, title: string): string | null {
  const ticket = textOf(pull.record, 'jira_ticket');
  if (!ticket || title.includes(ticket) || pull.headRef.includes(ticket)) return null;
  return `Jira: ${ticket}`;
}

function detailRow(pull: Pull, commits: number): Row {
  const random = rng(`details:${pull.record.id}`);
  const lines = numberOf(pull.record, 'lines_changed');
  const additions = Math.round(lines * (0.4 + random.next() * 0.55));
  const merger = textOf(pull.record, 'last_reviewer') ?? pull.creator;
  const open = pull.state === 'OPEN';
  return rawRow('github_pull_details', `${pull.repo}#${pull.number}`, LOAD, {
    url: `${API}/repos/${pull.repo}/pulls/${pull.number}`,
    id: pull.id,
    node_id: nodeId('PR', `${pull.repo}#${pull.number}`),
    number: pull.number,
    state: open ? 'open' : 'closed',
    base: JSON.stringify({ ref: pull.baseRef, repo: pull.repo }),
    merged: pull.state === 'MERGED',
    mergeable: open ? true : null,
    rebaseable: open ? true : null,
    mergeable_state: open ? 'clean' : 'unknown',
    merged_by: pull.state === 'MERGED' ? JSON.stringify(githubUser(merger)) : null,
    comments: random.int(0, 3),
    review_comments: numberOf(pull.record, 'worded_comment_count') - reviewsWithBody(pull.record),
    commits,
    additions,
    deletions: lines - additions,
    changed_files: Math.max(1, Math.min(60, Math.round(lines / 25))),
    maintainer_can_modify: false,
  });
}

type PullRows = { pull: Row; details: Row; commits: Row[]; reviews: Row[]; events: Row[] };

function reviewRow(pull: Pull, r: Review, i: number): Row {
  return rawRow('github_reviews', `${pull.repo}#${pull.number}:${i}`, LOAD, {
    id: 1_500_000_000 + pull.record.id * 64 + i,
    pull_id: pull.id,
    pull_number: pull.number,
    repo: pull.repo,
    state: r.state,
    author: r.author,
    submitted_at: isoSeconds(r.at),
    body: r.body,
  });
}

function pullRows(pull: Pull, people: string[]): PullRows {
  const commits = commitsOf(pull);
  const headSha = commits.at(-1)?.sha ?? pull.mergeSha;
  const events = [...draftEvents(pull), ...closingEvents(pull, headSha)].sort(
    (a, b) => a.at.getTime() - b.at.getTime()
  );
  const reviews = reviewsOf(pull, people);
  const title = titleOf(pull);
  const drafts = events.filter(
    e => e.event === 'convert_to_draft' || e.event === 'ready_for_review'
  );
  const neverReadied = drafts.length === 0 && numberOf(pull.record, 'times_set_to_draft') > 0;
  const row = pullRow({
    repo: pull.repo,
    number: pull.number,
    id: pull.id,
    title,
    body: bodyOf(pull, title),
    user: pull.creator,
    created: pull.created,
    updated:
      latest([pull.created, pull.resolved, ...reviews.map(r => r.at), ...events.map(e => e.at)]) ??
      pull.created,
    closed: pull.resolved,
    merged: pull.state === 'MERGED' ? pull.resolved : undefined,
    draft: neverReadied || drafts.at(-1)?.event === 'convert_to_draft',
    head: { ref: pull.headRef, sha: headSha },
    base: { ref: pull.baseRef, sha: sha(`${pull.repo}:${pull.baseRef}:${pull.number}`) },
    mergeSha: pull.mergeSha,
  });
  return {
    pull: row,
    details: detailRow(pull, commits.length),
    commits: commits.map(c => commitRow(pull, pull.creator, c)),
    reviews: reviews.map((r, i) => reviewRow(pull, r, i)),
    events: events.map((e, i) => eventRow(pull, e, i)),
  };
}

// ── Release pull requests into main ──────────────────────────────────────────────────────────────

type Promotion = { pull: Row; commits: Row[]; covered: Map<number, string> };

/** Pull requests merged elsewhere and later reaching main, grouped by the release that took them. */
function releaseGroups(pulls: Pull[]): Map<string, Pull[]> {
  const groups = new Map<string, Pull[]>();
  for (const pull of pulls) {
    const reached = dateOf(pull.record, 'merged_to_main_at');
    if (pull.baseRef === 'main' || !reached) continue;
    const key = `${pull.repo} ${reached.toISOString()}`;
    groups.set(key, [...(groups.get(key) ?? []), pull]);
  }
  return groups;
}

function promotion(group: Pull[], number: number, index: number): Promotion {
  const [head] = group as [Pull];
  const merged = dateOf(head.record, 'merged_to_main_at') ?? EXTRACT_AT;
  const random = rng(`release:${head.repo}:${merged.toISOString()}`);
  const creator = random.pick(group).creator;
  const branch = random.pick(group).baseRef;
  const id = 800_000_000 + index;
  const ref = { repo: head.repo, number, id };
  const commits = group.map(p => {
    const commit = {
      sha: p.mergeSha,
      at: p.resolved ?? merged,
      message: `Merge pull request #${p.number} from ${p.headRef}`,
      parents: [sha(`${p.repo}:${p.baseRef}:${p.number}`), commitsOf(p).at(-1)?.sha ?? p.mergeSha],
    };
    return commitRow(ref, p.creator, commit);
  });
  const pull = pullRow({
    ...ref,
    title: `Release ${branch} to main`,
    body: null,
    user: creator,
    created: addSeconds(merged, -random.int(1, 24) * 3600),
    updated: merged,
    closed: merged,
    merged,
    draft: false,
    head: { ref: branch, sha: sha(`${head.repo}:${branch}:${merged.toISOString()}`) },
    base: { ref: 'main', sha: sha(`${head.repo}:main:${merged.toISOString()}`) },
    mergeSha: sha(`${head.repo}#${number}:merge`),
  });
  return {
    pull,
    commits,
    covered: new Map(group.map((p, i) => [p.record.id, commits[i]?._dlt_id as string])),
  };
}

function promotions(pulls: Pull[]): Promotion[] {
  const nextNumber = new Map<string, number>();
  for (const pull of pulls) {
    nextNumber.set(pull.repo, Math.max(nextNumber.get(pull.repo) ?? 0, pull.number + 1));
  }
  return [...releaseGroups(pulls).values()].map((group, index) => {
    const repo = group[0]?.repo ?? '';
    const number = nextNumber.get(repo) ?? 1;
    nextNumber.set(repo, number + 1);
    return promotion(group, number, index);
  });
}

// ── Tables ───────────────────────────────────────────────────────────────────────────────────────

export type GithubRaw = {
  tables: RawTable[];
  /** Pull request entity id → its rows' `_dlt_id`s, table by table. */
  pullRows: Map<number, string>;
  detailRows: Map<number, string>;
  commitRows: Map<number, string[]>;
  reviewRows: Map<number, string[]>;
  eventRows: Map<number, string[]>;
  /** Pull request entity id → the release pull request and merge commit that took it to main. */
  releases: Map<number, { pull: string; commit: string }>;
};

const text = (names: string[]) => Object.fromEntries(names.map(n => [n, 'VARCHAR']));
const TIMESTAMPS = text([]);
for (const column of ['created_at', 'updated_at', 'closed_at', 'merged_at'])
  TIMESTAMPS[column] = 'TIMESTAMPTZ';

const PULL_COLUMNS = {
  ...text(['title', 'body']),
  ...TIMESTAMPS,
  url: 'VARCHAR',
  id: 'BIGINT',
  ...text(['node_id', 'html_url', 'diff_url', 'patch_url', 'issue_url']),
  number: 'BIGINT',
  state: 'VARCHAR',
  locked: 'BOOLEAN',
  ...text([
    'user',
    'merge_commit_sha',
    'assignees',
    'requested_reviewers',
    'requested_teams',
    'labels',
  ]),
  draft: 'BOOLEAN',
  ...text([
    'commits_url',
    'review_comments_url',
    'review_comment_url',
    'comments_url',
    'statuses_url',
  ]),
  ...text(['head', 'base', '_links', 'author_association']),
  ...DLT_COLUMNS,
  ...text(['assignee', 'milestone']),
};
const PARENT_COLUMNS = { pull_id: 'BIGINT', pull_number: 'BIGINT', repo: 'VARCHAR' };

const DETAIL_COLUMNS = {
  ...text(['url']),
  id: 'BIGINT',
  node_id: 'VARCHAR',
  number: 'BIGINT',
  ...text(['state', 'base']),
  merged: 'BOOLEAN',
  mergeable: 'BOOLEAN',
  rebaseable: 'BOOLEAN',
  ...text(['mergeable_state', 'merged_by']),
  comments: 'BIGINT',
  review_comments: 'BIGINT',
  commits: 'BIGINT',
  additions: 'BIGINT',
  deletions: 'BIGINT',
  changed_files: 'BIGINT',
  maintainer_can_modify: 'BOOLEAN',
  ...DLT_COLUMNS,
};

const COMMIT_COLUMNS = {
  ...text([
    'sha',
    'node_id',
    'url',
    'html_url',
    'comments_url',
    'commit',
    'author',
    'committer',
    'parents',
  ]),
  ...PARENT_COLUMNS,
  ...DLT_COLUMNS,
};

const REVIEW_COLUMNS = {
  id: 'BIGINT',
  ...PARENT_COLUMNS,
  ...text(['state', 'author']),
  submitted_at: 'TIMESTAMPTZ',
  body: 'VARCHAR',
  ...DLT_COLUMNS,
};

const EVENT_COLUMNS = {
  id: 'BIGINT',
  ...text(['node_id', 'url', 'actor', 'event', 'commit_id', 'commit_url']),
  created_at: 'TIMESTAMPTZ',
  performed_via_github_app: 'VARCHAR',
  ...PARENT_COLUMNS,
  ...DLT_COLUMNS,
};

const ids = (rows: Row[]) => rows.map(r => r._dlt_id as string);

/** Every person in the golden data, for picking extra reviewers. */
function peopleOf(golden: Golden): string[] {
  const keys = ['creator', 'first_reviewer', 'last_reviewer', 'assignee'];
  const people = golden.entities.flatMap(e => keys.map(k => textOf(e, k)));
  return [...new Set(people.filter((p): p is string => p !== undefined))].sort();
}

export function inventGithub(golden: Golden): GithubRaw {
  const pulls = golden.byType(PULL).map(toPull);
  const people = peopleOf(golden);
  const rows = pulls.map(p => pullRows(p, people));
  const releases = promotions(pulls);
  const releaseOf = new Map<number, { pull: string; commit: string }>();
  for (const release of releases) {
    for (const [entityId, commit] of release.covered) {
      releaseOf.set(entityId, { pull: release.pull._dlt_id as string, commit });
    }
  }
  const byPull = <T>(pick: (r: PullRows) => T) =>
    new Map(pulls.map((p, i) => [p.record.id, pick(rows[i] as PullRows)]));
  return {
    tables: [
      {
        name: 'github_pulls',
        columns: PULL_COLUMNS,
        rows: [...rows.map(r => r.pull), ...releases.map(r => r.pull)],
        orderBy: 'id',
      },
      {
        name: 'github_pull_details',
        columns: DETAIL_COLUMNS,
        rows: rows.map(r => r.details),
        orderBy: 'id',
      },
      {
        name: 'github_pull_commits',
        columns: COMMIT_COLUMNS,
        rows: [...rows.flatMap(r => r.commits), ...releases.flatMap(r => r.commits)],
        orderBy: 'pull_id, sha',
      },
      {
        name: 'github_reviews',
        columns: REVIEW_COLUMNS,
        rows: rows.flatMap(r => r.reviews),
        orderBy: 'id',
      },
      {
        name: 'github_pull_events',
        columns: EVENT_COLUMNS,
        rows: rows.flatMap(r => r.events),
        orderBy: 'id',
      },
    ],
    pullRows: byPull(r => r.pull._dlt_id as string),
    detailRows: byPull(r => r.details._dlt_id as string),
    commitRows: byPull(r => ids(r.commits)),
    reviewRows: byPull(r => ids(r.reviews)),
    eventRows: byPull(r => ids(r.events)),
    releases: releaseOf,
  };
}
