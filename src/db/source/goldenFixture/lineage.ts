import type { Golden, GoldenRecord } from './golden';
import { PULL, TICKET, WIP, dateOf, textOf } from './golden';
import type { GithubRaw } from './githubRaw';
import type { JiraRaw } from './jiraRaw';
import { STATUS_DATE_KEYS, ticketCreated } from './jiraRaw';
import type { Row } from './rawTable';
import { EXTRACT_AT, isoSeconds } from './rawTable';

// The golden entities and values as a pipeline snapshot would hold them (pipeline/CONTRACT.md):
// each row with `_row_id`, the rows it was built from in `_sources`, and per column the columns
// it reads in `_fields`. The rows are split into parts, one per invented job, as each job writes
// its own part of the two entity tables.

type SourceRef = { table: string; row_id: string };
type Fields = Record<string, string[]>;
type Lineage = { refs: string[]; sources: SourceRef[] };

export type Part = { job: string; entities: Row[]; metadata: Row[] };

/** Where a key's values come from: its job, and for one entity the refs and sources. */
type Rule = { job: string; lineage: (record: GoldenRecord) => Lineage };

type Context = {
  jira: JiraRaw;
  github: GithubRaw;
  /** Ticket entity id → the pull requests naming it. */
  ticketPulls: Map<number, GoldenRecord[]>;
  ticketByKey: Map<string, GoldenRecord>;
};

const raw = (table: string, ids: Array<string | undefined>): SourceRef[] =>
  ids
    .filter((id): id is string => id !== undefined)
    .map(id => ({ table: `raw.${table}`, row_id: id }));
const entities = (records: GoldenRecord[]): SourceRef[] =>
  records.map(r => ({ table: 'entities', row_id: String(r.id) }));

const issueField = (path: string) => `raw.jira_issues.fields:${path}`;
const pullEntity = (key: string) => `entities[type=${PULL}].${key}`;
const ticketEntity = (key: string) => `entities[type=${TICKET}].${key}`;
const STATUS_HISTORY = ['raw.jira_issues.changelog:$.histories', 'raw.jira_statuses.name'];
const EVENT = ['raw.github_pull_events.event', 'raw.github_pull_events.created_at'];
const COMMIT_DATE = 'raw.github_pull_commits.commit:$.author.date';
const REVIEW_AT = 'raw.github_reviews.submitted_at';

function ticketRules(ctx: Context): Record<string, Rule> {
  const issue = (r: GoldenRecord) => raw('jira_issues', [ctx.jira.issueRows.get(r.id)]);
  const fromIssue = (path: string): Rule => ({
    job: 'jira_tickets',
    lineage: r => ({ refs: [issueField(path)], sources: issue(r) }),
  });
  const statusDate = (status: string): Rule => ({
    job: 'ticket_status_times',
    lineage: r => ({
      refs: STATUS_HISTORY,
      sources: [...issue(r), ...raw('jira_statuses', [ctx.jira.statusRows.get(status)])],
    }),
  });
  const sprint = (refs: string[]): Rule => ({
    job: 'ticket_sprints',
    lineage: r => {
      const rows = ctx.jira.sprintRows.get(r.id);
      return rows
        ? {
            refs,
            sources: [
              ...raw('jira_sprint_issues', [rows.sprintIssue]),
              ...raw('jira_sprints', [rows.sprint]),
            ],
          }
        : { refs: [], sources: issue(r) };
    },
  });
  const rollup = (keys: string[]): Rule => ({
    job: 'ticket_github_rollup',
    lineage: r => {
      const pulls = ctx.ticketPulls.get(r.id) ?? [];
      return pulls.length > 0
        ? { refs: keys.map(pullEntity), sources: entities(pulls) }
        : { refs: [], sources: [] };
    },
  });
  const leadTime = (refs: string[]): Rule => ({
    job: 'ticket_lead_time',
    lineage: r => ({ refs, sources: entities([r, ...(ctx.ticketPulls.get(r.id) ?? [])]) }),
  });
  return {
    ticket_type: fromIssue('$.issuetype.name'),
    priority: fromIssue('$.priority.name'),
    assignee: fromIssue('$.assignee.name'),
    jira_created_at: fromIssue('$.created'),
    ...Object.fromEntries(STATUS_DATE_KEYS.map(([key, status]) => [key, statusDate(status)])),
    iteration: sprint(['raw.jira_sprint_issues.sprint_id']),
    iteration_start_at: sprint(['raw.jira_sprints.start_at']),
    iteration_done_at: sprint(['raw.jira_sprints.completed_at']),
    seconds_between_last_iteration: sprint([
      'raw.jira_sprints.start_at',
      'raw.jira_sprints.end_at',
    ]),
    gh_author: rollup(['creator']),
    gh_first_pr_created_at: rollup(['created_at']),
    gh_first_commit_at: rollup(['first_commit_at']),
    gh_last_ready_at: rollup(['last_ready_at']),
    gh_last_review_at: rollup(['last_review_at']),
    gh_prs_merged: rollup(['state']),
    gh_prs_closed: rollup(['state']),
    gh_prs_open: rollup(['state']),
    gh_last_pr_merged_at: rollup(['state', 'resolved_at']),
    gh_last_pr_closed_at: rollup(['state', 'resolved_at']),
    gh_last_pr_merged_to_main_at: rollup(['merged_to_main_at']),
    grooming_lead_time_seconds: leadTime([
      ticketEntity('jira_created_at'),
      ticketEntity('jira_in_progress_at'),
    ]),
    queued_for_dev_lead_time_seconds: leadTime([
      ticketEntity('jira_todo_at'),
      ticketEntity('jira_in_progress_at'),
    ]),
    development_lead_time_seconds: leadTime([
      ticketEntity('jira_in_progress_at'),
      pullEntity('last_ready_at'),
    ]),
    review_lead_time_seconds: leadTime([
      pullEntity('last_ready_at'),
      pullEntity('merged_to_main_at'),
    ]),
    quality_inspection_seconds: leadTime([
      ticketEntity('quality_inspection_at'),
      ticketEntity('ready_for_release_at'),
    ]),
    release_seconds: leadTime([ticketEntity('ready_for_release_at'), ticketEntity('jira_done_at')]),
    dev_qi_cowork_seconds: leadTime([
      ticketEntity('quality_inspection_at'),
      pullEntity('last_ready_at'),
    ]),
    computed_completed_at: leadTime([
      ticketEntity('jira_done_at'),
      pullEntity('merged_to_main_at'),
    ]),
    total_lead_time_seconds: leadTime([
      ticketEntity('jira_created_at'),
      ticketEntity('computed_completed_at'),
    ]),
    unaccounted_time_seconds: leadTime([ticketEntity('total_lead_time_seconds')]),
    work_in_progress_as_of: { job: 'ticket_lead_time', lineage: () => ({ refs: [], sources: [] }) },
  };
}

function pullSources(ctx: Context) {
  const g = ctx.github;
  return {
    pull: (r: GoldenRecord) => raw('github_pulls', [g.pullRows.get(r.id)]),
    details: (r: GoldenRecord) => raw('github_pull_details', [g.detailRows.get(r.id)]),
    commits: (r: GoldenRecord) => raw('github_pull_commits', g.commitRows.get(r.id) ?? []),
    reviews: (r: GoldenRecord) => raw('github_reviews', g.reviewRows.get(r.id) ?? []),
    events: (r: GoldenRecord) => raw('github_pull_events', g.eventRows.get(r.id) ?? []),
  };
}

type PullSource = keyof ReturnType<typeof pullSources>;

function mergedToMain(ctx: Context, withOwnMerge: boolean): Rule {
  const { pull } = pullSources(ctx);
  return {
    job: 'pr_merge_to_main',
    lineage: r => {
      const own = withOwnMerge ? pull(r) : [];
      const release = ctx.github.releases.get(r.id);
      if (release) {
        return {
          refs: ['raw.github_pulls.merged_at', 'raw.github_pull_commits.sha'],
          sources: [
            ...own,
            ...raw('github_pulls', [release.pull]),
            ...raw('github_pull_commits', [release.commit]),
          ],
        };
      }
      return dateOf(r, 'merged_to_main_at')
        ? { refs: ['raw.github_pulls.merged_at'], sources: pull(r) }
        : { refs: [], sources: [] };
    },
  };
}

function pullRules(ctx: Context): Record<string, Rule> {
  const sources = pullSources(ctx);
  const rule = (job: string, refs: string[], from: PullSource[]): Rule => ({
    job,
    lineage: r => ({ refs, sources: from.flatMap(source => sources[source](r)) }),
  });
  const pullField = (column: string) =>
    rule('pull_requests', [`raw.github_pulls.${column}`], ['pull']);
  const drafts = (refs: string[], from: PullSource[] = ['events']) => rule('pr_drafts', refs, from);
  const reviews = (refs: string[], from: PullSource[] = ['reviews']) =>
    rule('pr_reviews', refs, from);
  return {
    repo: pullField('base:$.repo'),
    pr_number: pullField('number'),
    creator: pullField('user:$.login'),
    branch: pullField('head:$.ref'),
    target_branch: pullField('base:$.ref'),
    title: pullField('title'),
    created_at: pullField('created_at'),
    resolved_at: pullField('closed_at'),
    state: rule(
      'pull_requests',
      ['raw.github_pulls.state', 'raw.github_pulls.merged_at'],
      ['pull']
    ),
    jira_ticket: {
      job: 'pr_ticket_links',
      lineage: r => {
        const ticket = ctx.ticketByKey.get(textOf(r, 'jira_ticket') ?? '');
        const refs = [
          'raw.github_pulls.title',
          'raw.github_pulls.head:$.ref',
          'raw.github_pulls.body',
        ];
        return {
          refs: ticket ? [...refs, ticketEntity('name')] : refs,
          sources: [...sources.pull(r), ...entities(ticket ? [ticket] : [])],
        };
      },
    },
    first_commit_at: rule('pr_commits', [COMMIT_DATE], ['commits']),
    first_commit_to_pr_seconds: rule(
      'pr_commits',
      [COMMIT_DATE, 'raw.github_pulls.created_at'],
      ['commits', 'pull']
    ),
    dev_windows: rule('pr_commits', [COMMIT_DATE, ...EVENT], ['commits', 'events']),
    lines_changed: rule(
      'pr_commits',
      ['raw.github_pull_details.additions', 'raw.github_pull_details.deletions'],
      ['details']
    ),
    times_set_to_draft: drafts(
      ['raw.github_pull_events.event', 'raw.github_pulls.draft'],
      ['events', 'pull']
    ),
    ready_for_review_at: drafts([...EVENT, 'raw.github_pulls.created_at'], ['events', 'pull']),
    last_ready_at: drafts([...EVENT, 'raw.github_pulls.created_at'], ['events', 'pull']),
    all_time_in_draft_seconds: drafts(EVENT),
    time_in_draft_before_first_review_seconds: drafts([...EVENT, REVIEW_AT], ['events', 'reviews']),
    review_count: reviews(['raw.github_reviews.id']),
    first_reviewer: reviews(['raw.github_reviews.author', REVIEW_AT]),
    last_reviewer: reviews(['raw.github_reviews.author', REVIEW_AT]),
    first_review_at: reviews([REVIEW_AT]),
    last_review_at: reviews([REVIEW_AT]),
    worded_comment_count: reviews(
      ['raw.github_reviews.body', 'raw.github_pull_details.review_comments'],
      ['reviews', 'details']
    ),
    first_review_wait_seconds: reviews([REVIEW_AT, ...EVENT], ['reviews', 'events']),
    last_review_wait_seconds: reviews([REVIEW_AT, ...EVENT], ['reviews', 'events']),
    review_windows: rule(
      'pr_resolution',
      [...EVENT, 'raw.github_pulls.created_at'],
      ['events', 'pull']
    ),
    windows_resolved_to_reopened: rule('pr_resolution', EVENT, ['events']),
    graveyard_seconds: rule('pr_resolution', EVENT, ['events']),
    last_review_to_resolution_seconds: rule(
      'pr_resolution',
      [REVIEW_AT, 'raw.github_pulls.closed_at'],
      ['reviews', 'pull']
    ),
    unaccounted_seconds: rule(
      'pr_resolution',
      [COMMIT_DATE, REVIEW_AT, ...EVENT],
      ['commits', 'reviews', 'events']
    ),
    work_in_progress_as_of: rule('pr_resolution', [], []),
    merged_to_main_at: mergedToMain(ctx, false),
    merge_to_main_seconds: mergedToMain(ctx, true),
  };
}

/** The tickets a WIP snapshot lists under one of its `<status>_tickets` keys, or all of them. */
function listedTickets(ctx: Context, snapshot: GoldenRecord, key?: string): GoldenRecord[] {
  const keys = key ? [key] : [...snapshot.values.keys()].filter(k => k.endsWith('_tickets'));
  const names = keys.flatMap(k => (textOf(snapshot, k) ?? '').split(',')).filter(Boolean);
  const found = [...new Set(names)].map(name => ctx.ticketByKey.get(name));
  return found.filter((t): t is GoldenRecord => t !== undefined).sort((a, b) => a.id - b.id);
}

function wipRule(ctx: Context, key: string): Rule {
  const lineage = (refs: string[], listKey?: string) => (r: GoldenRecord) => {
    const tickets = listedTickets(ctx, r, listKey);
    return tickets.length > 0 ? { refs, sources: entities(tickets) } : { refs: [], sources: [] };
  };
  if (key.endsWith('_tickets'))
    return { job: 'wip_snapshots', lineage: lineage([ticketEntity('name')], key) };
  if (key === 'assignee_size')
    return { job: 'wip_snapshots', lineage: lineage([ticketEntity('assignee')]) };
  if (key === 'total_wip')
    return { job: 'wip_snapshots', lineage: lineage([ticketEntity('_row_id')]) };
  return {
    job: 'wip_snapshots',
    lineage: r =>
      r.values.has(`${key}_tickets`)
        ? lineage([ticketEntity('_row_id')], `${key}_tickets`)(r)
        : { refs: [], sources: [] },
  };
}

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────

const ENTITY_JOBS: Record<string, string> = {
  [TICKET]: 'jira_tickets',
  [PULL]: 'pull_requests',
  [WIP]: 'wip_snapshots',
};

function entityLineage(
  ctx: Context,
  record: GoldenRecord
): { name: string[]; created: string[]; sources: SourceRef[] } {
  if (record.type === TICKET) {
    return {
      name: ['raw.jira_issues.key'],
      created: [issueField('$.created')],
      sources: raw('jira_issues', [ctx.jira.issueRows.get(record.id)]),
    };
  }
  if (record.type === PULL) {
    return {
      name: ['raw.github_pulls.base:$.repo', 'raw.github_pulls.number'],
      created: ['raw.github_pulls.created_at'],
      sources: raw('github_pulls', [ctx.github.pullRows.get(record.id)]),
    };
  }
  return {
    name: [],
    created: [],
    sources: record.type === WIP ? entities(listedTickets(ctx, record)) : [],
  };
}

/** When an entity happened: what Waymark's date range filters on. */
export function entityCreatedAt(record: GoldenRecord): string {
  const byType: Record<string, () => Date | undefined> = {
    [TICKET]: () => ticketCreated(record),
    [PULL]: () => dateOf(record, 'created_at'),
    [WIP]: () => {
      const at = new Date(record.name);
      return Number.isNaN(at.getTime()) ? undefined : at;
    },
  };
  return isoSeconds(byType[record.type]?.() ?? EXTRACT_AT);
}

const metadataFields = (value: string[]): Fields => ({
  id: [],
  entity_id: [],
  entity_type: [],
  key: [],
  value,
  value_type: [],
  created_at: [],
  updated_at: [],
});

function ruleFor(
  ctx: Context,
  rules: Record<string, Record<string, Rule>>,
  record: GoldenRecord,
  key: string
): Rule {
  if (record.type === WIP) return wipRule(ctx, key);
  return (
    rules[record.type]?.[key] ?? {
      job: `${record.type}_values`,
      lineage: r => ({ refs: [], sources: entityLineage(ctx, r).sources }),
    }
  );
}

function contextOf(golden: Golden, jira: JiraRaw, github: GithubRaw): Context {
  const ticketPulls = new Map<number, GoldenRecord[]>();
  for (const pull of golden.byType(PULL)) {
    const ticket = golden.ticketByKey.get(textOf(pull, 'jira_ticket') ?? '');
    if (ticket) ticketPulls.set(ticket.id, [...(ticketPulls.get(ticket.id) ?? []), pull]);
  }
  return { jira, github, ticketPulls, ticketByKey: golden.ticketByKey };
}

/** The golden entities and metadata as snapshot parts, each row with its lineage. */
export function deriveParts(golden: Golden, jira: JiraRaw, github: GithubRaw): Part[] {
  const ctx = contextOf(golden, jira, github);
  const rules = { [TICKET]: ticketRules(ctx), [PULL]: pullRules(ctx) };
  const parts = new Map<string, Part>();
  const part = (job: string): Part => {
    const found = parts.get(job) ?? { job, entities: [], metadata: [] };
    parts.set(job, found);
    return found;
  };
  const byId = new Map(golden.entities.map(e => [e.id, e]));
  const createdAt = new Map(golden.entities.map(e => [e.id, entityCreatedAt(e)]));
  for (const record of golden.entities) {
    const lineage = entityLineage(ctx, record);
    part(ENTITY_JOBS[record.type] ?? `${record.type}s`).entities.push({
      _row_id: record.id,
      _sources: lineage.sources,
      _fields: { id: [], name: lineage.name, type: [], created_at: lineage.created },
      id: record.id,
      name: record.name,
      type: record.type,
      created_at: createdAt.get(record.id),
    });
  }
  for (const m of golden.metadata) {
    const record = byId.get(m.entity_id);
    if (!record) continue;
    const rule = ruleFor(ctx, rules, record, m.key);
    const { refs, sources } = rule.lineage(record);
    const created = createdAt.get(record.id);
    part(rule.job).metadata.push({
      _row_id: m.ordinal + 1,
      _sources: sources,
      _fields: metadataFields(refs),
      id: m.ordinal + 1,
      entity_id: m.entity_id,
      entity_type: record.type,
      key: m.key,
      value: m.value,
      value_type: m.value_type,
      created_at: created,
      updated_at: created,
    });
  }
  return [...parts.values()].sort((a, b) => a.job.localeCompare(b.job));
}
