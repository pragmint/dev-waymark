import type { Golden, GoldenRecord } from './golden';
import { TICKET, dateOf, earliest, latest, projectOf, textOf } from './golden';
import type { RawTable, Row } from './rawTable';
import { DLT_COLUMNS, EXTRACT_AT, addSeconds, iso, loadId, rawRow } from './rawTable';
import { rng } from './random';

// Raw Jira, shaped as the template's sources/jira.py stores Jira Server's REST v2 responses:
// issues from /rest/api/2/search?expand=changelog with the changelog cut to status changes,
// statuses from /rest/api/2/status, and sprints with their issues from the agile API.

const BASE_URL = 'https://jira.example.com';
const LOAD = loadId(0);

type Status = { id: string; name: string; category: 'new' | 'indeterminate' | 'done' };

export const STATUSES: readonly Status[] = [
  { id: '10000', name: 'Backlog', category: 'new' },
  { id: '10001', name: 'To Do', category: 'new' },
  { id: '3', name: 'In Progress', category: 'indeterminate' },
  { id: '10002', name: 'In PR Review', category: 'indeterminate' },
  { id: '10003', name: 'In Design Review', category: 'indeterminate' },
  { id: '10004', name: 'Ready for QA', category: 'indeterminate' },
  { id: '10005', name: 'In QA', category: 'indeterminate' },
  { id: '10006', name: 'Ready for Product Acceptance', category: 'indeterminate' },
  { id: '10007', name: 'Ready for Production', category: 'indeterminate' },
  { id: '10008', name: 'Blocked', category: 'indeterminate' },
  { id: '10009', name: 'Done', category: 'done' },
];

const CATEGORIES = {
  new: { id: 2, key: 'new', colorName: 'blue-gray', name: 'To Do' },
  indeterminate: { id: 4, key: 'indeterminate', colorName: 'yellow', name: 'In Progress' },
  done: { id: 3, key: 'done', colorName: 'green', name: 'Done' },
} as const;

/** The golden date keys a ticket's status history holds: when it first entered each status. */
export const STATUS_DATE_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['jira_todo_at', 'To Do'],
  ['jira_in_progress_at', 'In Progress'],
  ['quality_inspection_at', 'In QA'],
  ['ready_for_release_at', 'Ready for Production'],
  ['jira_done_at', 'Done'],
];

const ISSUE_TYPE_IDS: Record<string, string> = {
  Bug: '1',
  Task: '3',
  Epic: '10000',
  Story: '10001',
  'Sub-task': '10002',
  Subtask: '10003',
  Spike: '10004',
  Test: '10005',
  'Test Plan': '10006',
  'Test Execution': '10007',
  'Sub Test Execution': '10008',
  Operations: '10009',
};
const PRIORITY_IDS: Record<string, string> = {
  Highest: '1',
  High: '2',
  Medium: '3',
  Low: '4',
  Lowest: '5',
};

const SPRINT_DAYS = 14;

/** Jira Server's timestamp format: `2024-12-19T16:25:28.000+0000`. */
export function jiraTime(date: Date): string {
  return iso(date).replace(/Z$/, '+0000');
}

function statusByName(name: string): Status {
  return STATUSES.find(s => s.name === name) ?? (STATUSES[0] as Status);
}

function statusObject(status: Status): Row {
  return {
    self: `${BASE_URL}/rest/api/2/status/${status.id}`,
    description: '',
    iconUrl: `${BASE_URL}/images/icons/statuses/generic.png`,
    name: status.name,
    id: status.id,
    statusCategory: {
      self: `${BASE_URL}/rest/api/2/statuscategory/${CATEGORIES[status.category].id}`,
      ...CATEGORIES[status.category],
    },
  };
}

/** A Jira Server user: keyed by `name`, with no accountId. */
export function jiraUser(login: string): Row {
  const avatar = `${BASE_URL}/secure/useravatar?avatarId=10122`;
  return {
    self: `${BASE_URL}/rest/api/2/user?username=${login}`,
    name: login,
    key: `JIRAUSER${login.replace(/\D/g, '').padStart(5, '1')}`,
    avatarUrls: { '48x48': avatar, '24x24': avatar, '16x16': avatar, '32x32': avatar },
    displayName: login.replace(/^dev-/, 'Dev '),
    active: true,
    timeZone: 'UTC',
  };
}

type Transition = { at: Date; status: Status };

/** A ticket's status changes: one into each status the golden dates name, in time order. */
export function transitionsOf(ticket: GoldenRecord): Transition[] {
  return STATUS_DATE_KEYS.flatMap(([key, name]) => {
    const at = dateOf(ticket, key);
    return at ? [{ at, status: statusByName(name) }] : [];
  }).sort((a, b) => a.at.getTime() - b.at.getTime());
}

function changelog(ticket: GoldenRecord, transitions: Transition[], author: string): Row {
  let from = statusByName('Backlog');
  const histories = transitions.map((t, i) => {
    const item = {
      field: 'status',
      from: from.id,
      fromString: from.name,
      to: t.status.id,
      toString: t.status.name,
    };
    from = t.status;
    return { id: String(ticket.id * 100 + i), created: jiraTime(t.at), author, items: [item] };
  });
  return { complete: true, histories };
}

const PHRASES = [
  'Update the onboarding flow copy',
  'Fix pagination on the results table',
  'Add audit logging to account changes',
  'Investigate slow dashboard load',
  'Handle expired sessions gracefully',
  'Refactor the notification service',
  'Support CSV export for reports',
  'Validate address fields on checkout',
];

function summaryOf(ticket: GoldenRecord, titles: Map<string, string>): string {
  const title = titles.get(ticket.name);
  const cleaned = title
    ?.replace(ticket.name, '')
    .replace(/^[\s:[\]>/-]+/, '')
    .trim();
  return cleaned || rng(`summary:${ticket.id}`).pick(PHRASES);
}

function namedObject(kind: string, id: string, name: string): Row {
  return { self: `${BASE_URL}/rest/api/2/${kind}/${id}`, id, name };
}

function issueFields(ticket: GoldenRecord, created: Date, titles: Map<string, string>): Row {
  const transitions = transitionsOf(ticket);
  const status = transitions.at(-1)?.status ?? statusByName('Backlog');
  const project = projectOf(ticket.name);
  const issueType = textOf(ticket, 'ticket_type') ?? 'Task';
  const priority = textOf(ticket, 'priority');
  const assignee = textOf(ticket, 'assignee');
  const done = dateOf(ticket, 'jira_done_at');
  const reporter = jiraUser(rng(`reporter:${ticket.id}`).pick(['dev-001', 'dev-002', 'dev-003']));
  return {
    summary: summaryOf(ticket, titles),
    issuetype: {
      ...namedObject('issuetype', ISSUE_TYPE_IDS[issueType] ?? '3', issueType),
      subtask: issueType.startsWith('Sub'),
    },
    project: {
      ...namedObject('project', String(10000 + project.length), project),
      key: project,
      projectTypeKey: 'software',
    },
    status: statusObject(status),
    priority: priority ? namedObject('priority', PRIORITY_IDS[priority] ?? '3', priority) : null,
    assignee: assignee ? jiraUser(assignee) : null,
    reporter,
    creator: reporter,
    created: jiraTime(created),
    updated: jiraTime(latest([created, ...transitions.map(t => t.at)]) ?? created),
    resolutiondate: done ? jiraTime(done) : null,
    resolution: done ? namedObject('resolution', '10000', 'Done') : null,
    labels: [],
    components: [],
    fixVersions: [],
    description: null,
  };
}

/** When a ticket was created: its golden date, else its earliest status change. */
export function ticketCreated(ticket: GoldenRecord): Date {
  return (
    dateOf(ticket, 'jira_created_at') ??
    earliest(transitionsOf(ticket).map(t => t.at)) ??
    dateOf(ticket, 'gh_first_pr_created_at') ??
    EXTRACT_AT
  );
}

function issueRow(ticket: GoldenRecord, titles: Map<string, string>): Row {
  const id = String(20000 + ticket.id);
  const author = jiraUser(textOf(ticket, 'assignee') ?? 'dev-001').displayName as string;
  return rawRow('jira_issues', ticket.name, LOAD, {
    expand: 'operations,versionedRepresentations,editmeta,changelog,renderedFields',
    id,
    self: `${BASE_URL}/rest/api/2/issue/${id}`,
    key: ticket.name,
    fields: JSON.stringify(issueFields(ticket, ticketCreated(ticket), titles)),
    changelog: JSON.stringify(changelog(ticket, transitionsOf(ticket), author)),
  });
}

type Sprint = { id: number; board: number; name: string; start: Date; end: Date };

function sprintsOfProject(project: string, board: number, tickets: GoldenRecord[]): Sprint[] {
  const dates = tickets.flatMap(t => [ticketCreated(t), dateOf(t, 'jira_in_progress_at')]);
  const first = earliest(dates) ?? EXTRACT_AT;
  const last = latest([...dates, EXTRACT_AT]) ?? EXTRACT_AT;
  const start = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate(), 9)
  );
  const sprints: Sprint[] = [];
  for (let at = start; at <= last; at = addSeconds(at, SPRINT_DAYS * 86400)) {
    const n = sprints.length + 1;
    const end = addSeconds(at, SPRINT_DAYS * 86400);
    sprints.push({ id: board * 1000 + n, board, name: `${project} Sprint ${n}`, start: at, end });
  }
  return sprints;
}

function sprintRow(sprint: Sprint): Row {
  const state = sprint.end <= EXTRACT_AT ? 'closed' : 'active';
  return rawRow('jira_sprints', String(sprint.id), LOAD, {
    id: sprint.id,
    name: sprint.name,
    state,
    goal: null,
    origin_board_id: sprint.board,
    created_at: iso(addSeconds(sprint.start, -3 * 86400)),
    start_at: iso(sprint.start),
    end_at: iso(sprint.end),
    completed_at: state === 'closed' ? iso(sprint.end) : null,
  });
}

export type JiraRaw = {
  tables: RawTable[];
  /** Ticket entity id → its raw.jira_issues `_dlt_id`. */
  issueRows: Map<number, string>;
  /** Status name → its raw.jira_statuses `_dlt_id`. */
  statusRows: Map<string, string>;
  /** Ticket entity id → its raw.jira_sprint_issues and raw.jira_sprints `_dlt_id`s. */
  sprintRows: Map<number, { sprintIssue: string; sprint: string }>;
};

function projectSprints(tickets: GoldenRecord[]): Sprint[] {
  const projects = [...new Set(tickets.map(t => projectOf(t.name)))].sort();
  return projects.flatMap((project, i) =>
    sprintsOfProject(
      project,
      i + 1,
      tickets.filter(t => projectOf(t.name) === project)
    )
  );
}

function sprintIssues(tickets: GoldenRecord[], sprints: Sprint[], sprintRows: Row[]) {
  const rows: Row[] = [];
  const refs = new Map<number, { sprintIssue: string; sprint: string }>();
  for (const ticket of tickets) {
    const started = dateOf(ticket, 'jira_in_progress_at');
    const project = projectOf(ticket.name);
    const index = sprints.findIndex(
      s => s.name.startsWith(`${project} `) && started && s.start <= started && started < s.end
    );
    const sprint = sprints[index];
    if (!sprint || !started) continue;
    const row = rawRow('jira_sprint_issues', `${sprint.id}:${ticket.name}`, LOAD, {
      sprint_id: sprint.id,
      issue_id: String(20000 + ticket.id),
      issue_key: ticket.name,
    });
    rows.push(row);
    refs.set(ticket.id, {
      sprintIssue: row._dlt_id as string,
      sprint: sprintRows[index]?._dlt_id as string,
    });
  }
  return { rows, refs };
}

/** Raw Jira for the golden tickets; `titles` are their pull requests' titles, for summaries. */
export function inventJira(golden: Golden, titles: Map<string, string>): JiraRaw {
  const tickets = golden.byType(TICKET);
  const issues = tickets.map(t => issueRow(t, titles));
  const statuses = STATUSES.map(s =>
    rawRow('jira_statuses', s.id, LOAD, {
      id: s.id,
      name: s.name,
      category_key: CATEGORIES[s.category].key,
      category_name: CATEGORIES[s.category].name,
    })
  );
  const sprints = projectSprints(tickets);
  const sprintRowList = sprints.map(sprintRow);
  const members = sprintIssues(tickets, sprints, sprintRowList);
  const text = (names: string[]) => Object.fromEntries(names.map(n => [n, 'VARCHAR']));
  return {
    tables: [
      {
        name: 'jira_issues',
        columns: {
          ...text(['expand', 'id', 'self', 'key', 'fields', 'changelog']),
          ...DLT_COLUMNS,
        },
        rows: issues,
        orderBy: 'key',
      },
      {
        name: 'jira_statuses',
        columns: { ...text(['id', 'name', 'category_key', 'category_name']), ...DLT_COLUMNS },
        rows: statuses,
        orderBy: 'id',
      },
      {
        name: 'jira_sprints',
        columns: {
          id: 'BIGINT',
          ...text(['name', 'state', 'goal']),
          origin_board_id: 'BIGINT',
          ...text(['created_at', 'start_at', 'end_at', 'completed_at']),
          ...DLT_COLUMNS,
        },
        rows: sprintRowList,
        orderBy: 'id',
      },
      {
        name: 'jira_sprint_issues',
        columns: { sprint_id: 'BIGINT', ...text(['issue_id', 'issue_key']), ...DLT_COLUMNS },
        rows: members.rows,
        orderBy: 'issue_key',
      },
    ],
    issueRows: new Map(tickets.map((t, i) => [t.id, issues[i]?._dlt_id as string])),
    statusRows: new Map(STATUSES.map((s, i) => [s.name, statuses[i]?._dlt_id as string])),
    sprintRows: members.refs,
  };
}
