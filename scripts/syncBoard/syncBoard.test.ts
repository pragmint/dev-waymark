import { describe, expect, test } from 'bun:test';
import { parseArguments, syncBoard } from './syncBoard';

const projectId = 'PVT_board';
const fieldId = 'PVTSSF_status';

const url = (number: number) => `https://github.com/pragmint/dev-waymark/issues/${number}`;

const board = {
  id: projectId,
  field: {
    id: fieldId,
    options: [
      { id: 'opt_notdone', name: 'Not done' },
      { id: 'opt_backlog', name: 'Backlog' },
      { id: 'opt_ready', name: 'Ready' },
      { id: 'opt_progress', name: 'In progress' },
      { id: 'opt_review', name: 'In review' },
      { id: 'opt_done', name: 'Done' },
    ],
  },
};

type RawIssue = ReturnType<typeof rawIssue>;

function rawIssue(number: number, status: string | null = 'Backlog') {
  return {
    number,
    url: url(number),
    state: 'OPEN',
    stateReason: null as string | null,
    parent: null as { number: number } | null,
    labels: { nodes: [] as { name: string }[] },
    subIssues: { nodes: [] as { number: number; state: string }[] },
    closedAt: null as string | null,
    closedByPullRequestsReferences: {
      nodes: [] as { number: number; state: string; isDraft: boolean; closedAt: string | null }[],
    },
    projectItems: {
      nodes:
        status === null
          ? []
          : [
              { id: 'PVTI_other', project: { id: 'PVT_other' }, fieldValueByName: null },
              {
                id: `PVTI_${number}`,
                project: { id: projectId },
                fieldValueByName: { name: status },
              },
            ],
    },
    timelineItems: {
      nodes: [
        {
          actor: { login: 'IanDCarroll' },
          createdAt: '2026-12-07T01:00:00Z',
          project: { id: projectId },
        },
        {
          actor: { login: 'someone-else' },
          createdAt: '2026-12-07T02:00:00Z',
          project: { id: 'PVT_other' },
        },
        {},
      ] as object[],
    },
    stateChanges: { nodes: [] as object[] },
    labelEvents: { nodes: [{ createdAt: '2026-12-07T00:00:00Z', label: { name: 'other' } }] },
  };
}

function standInGh(issues: RawIssue[], answers: Record<string, string> = {}) {
  const commands: string[] = [];
  const gh = async (args: string[]) => {
    const command = `gh ${args.join(' ')}`;
    commands.push(command);
    const issueRead = /^gh api graphql -F number=(\d+)/.exec(command);
    if (issueRead) {
      return JSON.stringify(issues.find(each => each.number === Number(issueRead[1])));
    }
    if (command.includes('organization(login:')) {
      return JSON.stringify(board);
    }
    return Object.entries(answers).find(([start]) => command.startsWith(start))?.[1] ?? '';
  };
  const writes = () =>
    commands.filter(command =>
      /^gh (project item-(edit|add|archive)|issue (reopen|comment|close|edit))/.test(command)
    );
  return { gh, commands, writes };
}

const moveTo = (item: string, option: string) =>
  `gh project item-edit --project-id ${projectId} --field-id ${fieldId} --id ${item} --single-select-option-id ${option}`;

const itemList = (items: object[]) => ({
  'gh project item-list 3 --owner pragmint': JSON.stringify({ items, totalCount: items.length }),
});

describe('syncBoard', () => {
  test('moves the triggering issue to the Status the rules give it', async () => {
    const issue = { ...rawIssue(5, 'Ready') };
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_backlog')]);
  });

  test('reads an issue from dev-waymark by number', async () => {
    const { gh, commands } = standInGh([rawIssue(5)]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(commands.filter(command => command.startsWith('gh api graphql -F'))).toEqual([
      expect.stringMatching(
        /^gh api graphql -F number=5 -f query=.*repository\(owner:"pragmint",name:"dev-waymark"\).* --jq \.data\.repository\.issue$/s
      ),
    ]);
  });

  test("reports the last Status change on this board, not another project's", async () => {
    const { gh } = standInGh([rawIssue(5, 'Ready')]);

    const summary = await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(summary).toContain(
      `- Did move ${url(5)}: Ready → Backlog, last set by IanDCarroll at 2026-12-07T01:00:00Z`
    );
  });

  test("also syncs the issue's parent and the parent's open sub-issues", async () => {
    const child = { ...rawIssue(5, 'Backlog'), parent: { number: 1 } };
    child.closedByPullRequestsReferences.nodes.push({
      number: 9,
      state: 'OPEN',
      isDraft: true,
      closedAt: null,
    });
    const parent = rawIssue(1, 'Backlog');
    parent.subIssues.nodes.push({ number: 5, state: 'OPEN' }, { number: 6, state: 'OPEN' });
    const sibling = { ...rawIssue(6, 'Ready'), parent: { number: 1 } };
    sibling.labels.nodes.push({ name: 'ready-for-agent' });
    const { gh, writes } = standInGh([child, parent, sibling]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_progress'), moveTo('PVTI_1', 'opt_ready')]);
  });

  test('adds an issue that is not on the board before setting its Status', async () => {
    const { gh, writes } = standInGh([rawIssue(5, null)], {
      'gh project item-add': 'PVTI_new\n',
    });

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([
      `gh project item-add 3 --owner pragmint --url ${url(5)} --format json --jq .id`,
      moveTo('PVTI_new', 'opt_backlog'),
    ]);
  });

  test("adds the event's issue's parent to the board, but not the parent's other sub-issues", async () => {
    const child = { ...rawIssue(5, 'Backlog'), parent: { number: 1 } };
    const parent = rawIssue(1, null);
    parent.subIssues.nodes.push({ number: 5, state: 'OPEN' }, { number: 6, state: 'OPEN' });
    const sibling = { ...rawIssue(6, null), parent: { number: 1 } };
    sibling.labels.nodes.push({ name: 'ready-for-agent' });
    const { gh, writes } = standInGh([child, parent, sibling], {
      'gh project item-add': 'PVTI_new\n',
    });

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([
      `gh project item-add 3 --owner pragmint --url ${url(1)} --format json --jq .id`,
      moveTo('PVTI_new', 'opt_backlog'),
    ]);
  });

  test('reopens a closed parent with an open sub-issue and comments why', async () => {
    const parent = { ...rawIssue(1, 'Done'), state: 'CLOSED', stateReason: 'COMPLETED' };
    parent.subIssues.nodes.push({ number: 5, state: 'OPEN' });
    const { gh, writes } = standInGh([parent, { ...rawIssue(5), parent: { number: 1 } }]);

    await syncBoard(gh, { kind: 'issue', number: 1 }, false);

    expect(writes()).toEqual([
      'gh issue reopen 1 --repo pragmint/dev-waymark',
      'gh issue comment 1 --repo pragmint/dev-waymark --body Revived because these sub-issues are still open: #5.',
      moveTo('PVTI_1', 'opt_backlog'),
    ]);
  });

  test('closes an issue a person dragged to Not done as not planned', async () => {
    const { gh, writes } = standInGh([rawIssue(5, 'Not done')]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual(['gh issue close 5 --repo pragmint/dev-waymark --reason not planned']);
  });

  test("leaves the App's own move to Not done to the rules", async () => {
    const issue = rawIssue(5, 'Not done');
    issue.timelineItems.nodes = [
      {
        actor: { login: 'dev-waymark-board' },
        createdAt: '2026-12-07T01:00:00Z',
        project: { id: projectId },
      },
    ];
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_backlog')]);
  });

  test("doesn't revive an issue reopened before the App last set its card", async () => {
    const issue = rawIssue(5, 'Not done');
    issue.timelineItems.nodes = [
      {
        actor: { login: 'dev-waymark-board' },
        createdAt: '2026-12-07T03:00:00Z',
        project: { id: projectId },
      },
    ];
    issue.stateChanges.nodes = [
      { __typename: 'ClosedEvent', createdAt: '2026-12-07T01:00:00Z', stateReason: 'NOT_PLANNED' },
      { __typename: 'ReopenedEvent', createdAt: '2026-12-07T02:00:00Z', actor: { login: 'Dave' } },
    ];
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_backlog')]);
  });

  test('revives an issue a person reopened after the App last set its card', async () => {
    const issue = rawIssue(5, 'Not done');
    issue.timelineItems.nodes = [
      {
        actor: { login: 'dev-waymark-board[bot]' },
        createdAt: '2026-12-07T00:00:00Z',
        project: { id: projectId },
      },
      // A change by someone GitHub can't name is no write by the App.
      { actor: null, createdAt: '2026-12-07T03:00:00Z', project: { id: projectId } },
    ];
    issue.stateChanges.nodes = [
      { __typename: 'ClosedEvent', createdAt: '2026-12-07T01:00:00Z', stateReason: 'NOT_PLANNED' },
      { __typename: 'ReopenedEvent', createdAt: '2026-12-07T02:00:00Z', actor: { login: 'Dave' } },
      { __typename: 'ClosedEvent', createdAt: '2026-12-06T01:00:00Z', stateReason: 'COMPLETED' },
    ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([
      'gh issue edit 5 --repo pragmint/dev-waymark --add-label revived',
      'gh issue comment 5 --repo pragmint/dev-waymark --body Revived by @Dave',
      moveTo('PVTI_5', 'opt_backlog'),
    ]);
  });

  test('takes revived off and puts it back to revive an issue a second time', async () => {
    const issue = { ...rawIssue(5, 'Backlog'), state: 'CLOSED', stateReason: 'NOT_PLANNED' };
    issue.closedAt = '2026-12-07T00:30:00Z';
    issue.labels.nodes.push({ name: 'revived' });
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([
      'gh issue reopen 5 --repo pragmint/dev-waymark',
      'gh issue edit 5 --repo pragmint/dev-waymark --remove-label revived',
      'gh issue edit 5 --repo pragmint/dev-waymark --add-label revived',
      'gh issue comment 5 --repo pragmint/dev-waymark --body Revived by @IanDCarroll',
    ]);
  });

  test('reads when an issue was last revived, and ignores PRs closed before it', async () => {
    const issue = rawIssue(5, 'Not done');
    issue.timelineItems.nodes = [];
    issue.labelEvents.nodes = [
      { createdAt: '2026-12-07T01:00:00Z', label: { name: 'revived' } },
      { createdAt: '2026-12-07T03:00:00Z', label: { name: 'revived' } },
      { createdAt: '2026-12-07T04:00:00Z', label: { name: 'other' } },
    ];
    issue.closedByPullRequestsReferences.nodes.push(
      { number: 7, state: 'CLOSED', isDraft: false, closedAt: '2026-12-07T02:00:00Z' },
      { number: 8, state: 'MERGED', isDraft: false, closedAt: '2026-12-07T05:00:00Z' }
    );
    const { gh, writes } = standInGh([issue]);

    await syncBoard(gh, { kind: 'issue', number: 5 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_backlog')]);
  });

  test('syncs the issues a pull request closes', async () => {
    const { gh, writes } = standInGh([rawIssue(5, 'Ready')], {
      'gh pr view 9 --repo pragmint/dev-waymark --json closingIssuesReferences': JSON.stringify({
        closingIssuesReferences: [{ number: 5 }],
      }),
    });

    await syncBoard(gh, { kind: 'pull-request', number: 9 }, false);

    expect(writes()).toEqual([moveTo('PVTI_5', 'opt_backlog')]);
  });

  test("sweeps every dev-waymark issue and draft card on the board, and nothing else's", async () => {
    const { gh, writes } = standInGh([rawIssue(5, 'Ready'), rawIssue(6, 'Backlog')], {
      'gh api graphql -f id=': 'null',
      ...itemList([
        { id: 'PVTI_5', content: { type: 'Issue', number: 5, repository: 'pragmint/dev-waymark' } },
        { id: 'PVTI_6', content: { type: 'Issue', number: 6, repository: 'pragmint/dev-waymark' } },
        { id: 'PVTI_x', content: { type: 'Issue', number: 7, repository: 'pragmint/elsewhere' } },
        { id: 'PVTI_pr', content: { type: 'PullRequest', number: 9 } },
        { id: 'PVTI_d', status: 'Ready', content: { type: 'DraftIssue', title: 'An idea' } },
        { id: 'PVTI_e', content: { type: 'DraftIssue', title: 'No Status yet' } },
        { id: 'PVTI_f', status: 'Not done', content: { type: 'DraftIssue', title: 'Dropped' } },
      ]),
    });

    await syncBoard(gh, { kind: 'all' }, false);

    expect(writes()).toEqual([
      moveTo('PVTI_5', 'opt_backlog'),
      moveTo('PVTI_d', 'opt_backlog'),
      moveTo('PVTI_e', 'opt_backlog'),
      'gh project item-archive 3 --owner pragmint --id PVTI_f',
    ]);
  });

  test('reports who last set a draft card, and when', async () => {
    const { gh } = standInGh([], {
      ...itemList([
        { id: 'PVTI_d', status: 'Ready', content: { type: 'DraftIssue', title: 'An idea' } },
      ]),
      'gh api graphql -f id=PVTI_d': JSON.stringify({
        updatedAt: '2026-12-07T02:00:00Z',
        creator: { login: 'IanDCarroll' },
      }),
    });

    const summary = await syncBoard(gh, { kind: 'all' }, true);

    expect(summary).toContain(
      '- Would move draft "An idea": Ready → Backlog, last set by IanDCarroll at 2026-12-07T02:00:00Z'
    );
  });

  test('writes nothing in a dry run, but still reports what it would change', async () => {
    const parent = { ...rawIssue(1, 'Done'), state: 'CLOSED', stateReason: 'COMPLETED' };
    parent.subIssues.nodes.push({ number: 5, state: 'OPEN' });
    const { gh, writes } = standInGh([parent, { ...rawIssue(5, null), parent: { number: 1 } }]);

    const summary = await syncBoard(gh, { kind: 'issue', number: 5 }, true);

    expect(writes()).toEqual([]);
    expect(summary.split('\n')).toEqual([
      '### Sync the board: 4 change(s) (dry run)',
      `- Would move ${url(5)}: not on the board → Backlog`,
      `- Would reopen ${url(1)}`,
      `- Would comment on ${url(1)}: Revived because these sub-issues are still open: #5.`,
      `- Would move ${url(1)}: Done → Backlog, last set by IanDCarroll at 2026-12-07T01:00:00Z`,
    ]);
  });

  test("fails, naming the Status, when the board's Status field lacks one", async () => {
    const { gh } = standInGh([rawIssue(5)]);
    const realOptions = board.field.options;
    board.field.options = realOptions.filter(option => option.name !== 'In review');
    try {
      await expect(syncBoard(gh, { kind: 'issue', number: 5 }, false)).rejects.toThrow(
        "The board's Status field has no In review option"
      );
    } finally {
      board.field.options = realOptions;
    }
  });

  test('fails when gh answers with something other than an issue', async () => {
    const { gh } = standInGh([]);

    await expect(syncBoard(gh, { kind: 'issue', number: 5 }, false)).rejects.toThrow();
  });
});

describe('parseArguments', () => {
  test('sweeps the board for all', () => {
    expect(parseArguments(['all'], {})).toEqual({ target: { kind: 'all' }, dryRun: false });
  });

  test('turns on a dry run for --dry-run', () => {
    expect(parseArguments(['all', '--dry-run'], {})).toEqual({
      target: { kind: 'all' },
      dryRun: true,
    });
  });

  test.each(['issue', 'pull-request'] as const)(
    'syncs the %s the workflow names in SUBJECT and NUMBER',
    subject => {
      expect(parseArguments([], { SUBJECT: subject, NUMBER: '12' })).toEqual({
        target: { kind: subject, number: 12 },
        dryRun: false,
      });
    }
  );

  test('sweeps the board when the workflow names all as its SUBJECT', () => {
    expect(parseArguments([], { SUBJECT: 'all', NUMBER: '' })).toEqual({
      target: { kind: 'all' },
      dryRun: false,
    });
  });

  test.each([
    [['everything'], {}],
    [[], {}],
    [[], { SUBJECT: 'issue', NUMBER: 'twelve' }],
    [[], { SUBJECT: 'discussion', NUMBER: '12' }],
  ])('explains its usage for %p with %p', (argv, env) => {
    expect(() => parseArguments(argv, env)).toThrow('Usage: bun run sync:board [all] [--dry-run]');
  });
});
