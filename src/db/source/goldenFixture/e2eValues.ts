import type { Golden, GoldenEntity, GoldenMetadata } from './golden';
import { PULL, TICKET, goldenOf } from './golden';

// The values of the e2e fixture (fixtures/e2e/bucket/), which the Playwright servers read. It
// uses the golden dataset's keys at a tiny fraction of its size, so the same generator invents
// its raw records and lineage. Tests that paginate need more than 20 jira_ticket rows so page=3
// stays valid; the github_pr rows give the entity_type filter more than one value.

const TICKET_TYPES = ['Story', 'Bug', 'Task', 'Spike'];
const PRIORITIES = ['Low', 'Medium', 'High'];
const ASSIGNEES = ['dev-001', 'dev-002', 'dev-003'];
const REPO = 'ExampleOrg/waymark';

/** 2024-01-01 plus some days, as an ISO timestamp. */
function isoDate(dayOffset: number): string {
  return new Date(Date.UTC(2024, 0, 1 + dayOffset)).toISOString();
}

export function e2eValues(): Golden {
  const entities: GoldenEntity[] = [];
  const metadata: GoldenMetadata[] = [];
  const value = (value_type: string) => (entity_id: number, key: string, value: string) =>
    metadata.push({ ordinal: metadata.length, entity_id, key, value, value_type });
  const s = value('string');
  const n = value('number');
  const d = value('date');

  // 25 jira_ticket rows: enough for pagination's page=3 (per_page=10) and rich enough metadata
  // for all six visualization templates.
  for (let i = 1; i <= 25; i++) {
    entities.push({ id: i, name: `TH-${String(i).padStart(4, '0')}`, type: TICKET });
    s(i, 'ticket_type', TICKET_TYPES[i % TICKET_TYPES.length]);
    s(i, 'priority', PRIORITIES[i % PRIORITIES.length]);
    s(i, 'assignee', ASSIGNEES[i % ASSIGNEES.length]);
    n(i, 'iteration', String(i % 4));
    n(i, 'gh_prs_merged', String(1 + (i % 3)));
    n(i, 'total_lead_time_seconds', String(50_000 + i * 1_000));
    d(i, 'jira_created_at', isoDate(i));
    d(i, 'jira_in_progress_at', isoDate(i + 1));
    d(i, 'jira_done_at', isoDate(i + 3 + (i % 5)));
  }

  // 25 github_pr rows, with enough distinct creators (more than 20) that the default
  // distinctValues cap leaves them out of the initial page render. The filter editor must lift
  // that cap when it loads "values available with this filter disabled".
  for (let i = 26; i <= 50; i++) {
    const number = i - 25;
    entities.push({ id: i, name: `${REPO}/${number}`, type: PULL });
    s(i, 'repo', REPO);
    n(i, 'pr_number', String(number));
    s(i, 'state', i % 2 === 0 ? 'MERGED' : 'CLOSED');
    s(i, 'creator', `dev-${String(number).padStart(3, '0')}`);
    n(i, 'lines_changed', String(50 + i * 10));
    d(i, 'created_at', isoDate(i));
    d(i, 'resolved_at', isoDate(i + 2));
    // last_ready_at is set only on even rows. It's still a column of the github_pr type, so
    // filtering to the odd (null) rows must keep it visible though every value on the page is null.
    if (i % 2 === 0) d(i, 'last_ready_at', isoDate(i + 1));
  }

  return goldenOf(entities, metadata);
}
