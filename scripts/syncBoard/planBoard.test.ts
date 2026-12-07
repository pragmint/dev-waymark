import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueSnapshot, Snapshot } from './boardSnapshot';
import type { IssueStatus } from './issueStatus';
import { planBoard, type CardRef } from './planBoard';

const url = (number: number) => `https://github.com/pragmint/dev-waymark/issues/${number}`;

/** The sync's own last move, which is never a drag. */
const lastChange = { actor: 'dev-waymark-board', at: '2026-12-07T01:37:27Z' };

/** A person's drag of a card to a Status, at a time, after the sync last set it. */
const dragged = (number: number, status: BoardStatus | undefined, at = '2026-12-07T03:00:00Z') => ({
  itemId: `PVTI_${number}`,
  status,
  lastChange: { actor: 'IanDCarroll', at },
  lastSyncAt: lastChange.at,
});

function issue(number: number, overrides: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    number,
    id: `I_${number}`,
    url: url(number),
    state: 'OPEN',
    stateReason: null,
    labels: [],
    parent: null,
    subIssues: [],
    pullRequests: [],
    closedAt: null,
    lastReopen: undefined,
    revivedAt: null,
    readForFamily: false,
    card: onCard(number, 'Backlog'),
    issueStatus: undefined,
    ...overrides,
  };
}

function onCard(number: number, status: BoardStatus | undefined) {
  return { itemId: `PVTI_${number}`, status, lastChange, lastSyncAt: lastChange.at };
}

const openReview = { number: 9, state: 'OPEN' as const, isDraft: false, closedAt: null };
const closedEarlier = {
  number: 7,
  state: 'CLOSED' as const,
  isDraft: false,
  closedAt: '2026-12-07T01:00:00Z',
};
const openDraft = { number: 8, state: 'OPEN' as const, isDraft: true, closedAt: null };

const snapshot = (issues: IssueSnapshot[], drafts: Snapshot['drafts'] = []): Snapshot => ({
  issues,
  drafts,
});

const statusesOf = (issues: IssueSnapshot[], drafts: Snapshot['drafts'] = []) =>
  planBoard(snapshot(issues, drafts)).flatMap(change =>
    change.kind === 'setStatus' ? [`${nameOf(change.subject)} ${change.to}`] : []
  );

const nameOf = (subject: CardRef) =>
  'draft' in subject ? `draft "${subject.draft}"` : `#${subject.number}`;

describe('planBoard', () => {
  test('moves an open issue with nothing else to it to Backlog', () => {
    expect(planBoard(snapshot([issue(1, { card: onCard(1, 'Ready') })]))).toEqual([
      {
        kind: 'setStatus',
        subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
        from: 'Ready',
        to: 'Backlog',
        lastChange,
      },
    ]);
  });

  test('plans nothing for a card already at its Status', () => {
    expect(planBoard(snapshot([issue(1)]))).toEqual([]);
  });

  test.each(['ready-for-agent', 'ready-for-human'])(
    'moves an issue labelled %s to Ready',
    label => {
      expect(statusesOf([issue(1, { labels: [label] })])).toEqual(['#1 Ready']);
    }
  );

  test.each(['needs-triage', 'needs-info'])('gives %s no say in the Status', label => {
    expect(
      statusesOf([
        issue(1, { labels: [label], card: onCard(1, 'Ready') }),
        issue(2, { labels: [label, 'ready-for-agent'] }),
      ])
    ).toEqual(['#1 Backlog', '#2 Ready']);
  });

  test.each(['NOT_PLANNED', 'DUPLICATE'])('moves an issue closed as %s to Not done', reason => {
    expect(statusesOf([issue(1, { state: 'CLOSED', stateReason: reason })])).toEqual([
      '#1 Not done',
    ]);
  });

  test('moves an issue closed as completed to Done', () => {
    expect(statusesOf([issue(1, { state: 'CLOSED', stateReason: 'COMPLETED' })])).toEqual([
      '#1 Done',
    ]);
  });

  test('moves a closed issue to Done or Not done whatever its PRs and labels say', () => {
    const openPullRequest = { number: 9, state: 'OPEN' as const, isDraft: false, closedAt: null };
    expect(
      statusesOf([
        issue(1, {
          state: 'CLOSED',
          stateReason: 'COMPLETED',
          labels: ['ready-for-agent'],
          pullRequests: [openPullRequest],
        }),
        issue(2, { state: 'CLOSED', stateReason: 'NOT_PLANNED', pullRequests: [openPullRequest] }),
      ])
    ).toEqual(['#1 Done', '#2 Not done']);
  });

  test('moves an issue with an open ready-for-review PR to In review', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          pullRequests: [
            { number: 8, state: 'OPEN', isDraft: true, closedAt: null },
            { number: 9, state: 'OPEN', isDraft: false, closedAt: null },
          ],
        }),
      ])
    ).toEqual(['#1 In review']);
  });

  test('moves an issue with only an open draft PR to In progress', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          pullRequests: [
            { number: 8, state: 'OPEN', isDraft: true, closedAt: null },
            { number: 7, state: 'CLOSED', isDraft: false, closedAt: null },
          ],
        }),
      ])
    ).toEqual(['#1 In progress']);
  });

  test('moves an issue whose linked PR was closed unmerged to Not done', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          pullRequests: [{ number: 7, state: 'CLOSED', isDraft: false, closedAt: null }],
        }),
      ])
    ).toEqual(['#1 Not done']);
  });

  test('gives an open issue with only merged PRs its label Status', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          pullRequests: [{ number: 7, state: 'MERGED', isDraft: false, closedAt: null }],
        }),
      ])
    ).toEqual(['#1 Ready']);
  });

  test('moves a parent to the least advanced Status of its open sub-issues', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          subIssues: [
            { number: 2, state: 'OPEN' },
            { number: 3, state: 'OPEN' },
            { number: 4, state: 'CLOSED' },
          ],
        }),
        issue(2, { parent: 1, card: onCard(2, 'In review'), pullRequests: [openReview] }),
        issue(3, { parent: 1, card: onCard(3, 'Ready'), labels: ['ready-for-agent'] }),
        issue(4, { parent: 1, state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
      ])
    ).toEqual(['#1 Ready', '#4 Not done']);
  });

  test('follows a sub-issue to the Status this run gives it, not the one on its card', () => {
    expect(
      statusesOf([
        issue(1, { subIssues: [{ number: 2, state: 'OPEN' }] }),
        issue(2, { parent: 1, card: onCard(2, 'Backlog'), pullRequests: [openReview] }),
      ])
    ).toEqual(['#1 In review', '#2 In review']);
  });

  test('follows sub-issues of sub-issues', () => {
    expect(
      statusesOf([
        issue(1, { subIssues: [{ number: 2, state: 'OPEN' }] }),
        issue(2, { parent: 1, subIssues: [{ number: 3, state: 'OPEN' }] }),
        issue(3, { parent: 2, card: onCard(3, 'In review'), pullRequests: [openReview] }),
      ])
    ).toEqual(['#1 In review', '#2 In review']);
  });

  test("puts an issue's own open PR ahead of its sub-issues", () => {
    expect(
      statusesOf([
        issue(1, { subIssues: [{ number: 2, state: 'OPEN' }], pullRequests: [openDraft] }),
        issue(2, { parent: 1, labels: ['ready-for-agent'], card: onCard(2, 'Ready') }),
      ])
    ).toEqual(['#1 In progress']);
  });

  test('puts open sub-issues ahead of a PR closed unmerged', () => {
    expect(
      statusesOf([
        issue(1, {
          subIssues: [{ number: 2, state: 'OPEN' }],
          pullRequests: [{ number: 7, state: 'CLOSED', isDraft: false, closedAt: null }],
        }),
        issue(2, { parent: 1, labels: ['ready-for-agent'], card: onCard(2, 'Ready') }),
      ])
    ).toEqual(['#1 Ready']);
  });

  test("ignores an open sub-issue this run didn't read", () => {
    expect(
      statusesOf([
        issue(1, {
          subIssues: [
            { number: 2, state: 'OPEN' },
            { number: 3, state: 'OPEN' },
          ],
        }),
      ])
    ).toEqual([]);
  });

  test("doesn't add a sub-issue read only for its Status to the board, but follows it", () => {
    expect(
      statusesOf([
        issue(1, { card: undefined, subIssues: [{ number: 2, state: 'OPEN' }] }),
        issue(2, {
          parent: 1,
          labels: ['ready-for-agent'],
          card: undefined,
          readForFamily: true,
        }),
      ])
    ).toEqual(['#1 Ready']);
  });

  test('leaves an issue labelled moves-manually alone', () => {
    expect(
      planBoard(
        snapshot([
          issue(1, {
            labels: ['moves-manually'],
            state: 'CLOSED',
            stateReason: 'COMPLETED',
            card: onCard(1, 'In review'),
            subIssues: [{ number: 2, state: 'OPEN' }],
          }),
          issue(2, { parent: 1, card: onCard(2, 'Backlog') }),
        ])
      )
    ).toEqual([]);
  });

  test('takes a moves-manually sub-issue at the Status on its card', () => {
    expect(
      statusesOf([
        issue(1, { subIssues: [{ number: 2, state: 'OPEN' }] }),
        issue(2, { parent: 1, labels: ['moves-manually'], card: onCard(2, 'In progress') }),
      ])
    ).toEqual(['#1 In progress']);
  });

  test('moves a draft card to Backlog', () => {
    expect(
      statusesOf(
        [],
        [
          { title: 'An idea', card: onCard(5, 'Ready') },
          { title: 'Another', card: onCard(6, 'Backlog') },
        ]
      )
    ).toEqual(['draft "An idea" Backlog']);
  });

  test('reopens a closed parent with open sub-issues, naming them, and follows them', () => {
    expect(
      planBoard(
        snapshot([
          issue(1, {
            state: 'CLOSED',
            stateReason: 'COMPLETED',
            card: onCard(1, 'Done'),
            subIssues: [
              { number: 2, state: 'OPEN' },
              { number: 3, state: 'OPEN' },
              { number: 4, state: 'CLOSED' },
            ],
          }),
          issue(2, { parent: 1, card: onCard(2, 'In progress'), pullRequests: [openDraft] }),
          issue(3, { parent: 1, card: onCard(3, 'In review'), pullRequests: [openReview] }),
        ])
      ).filter(change => change.kind !== 'setStatus' || nameOf(change.subject) === '#1')
    ).toEqual([
      { kind: 'reopen', number: 1, url: url(1) },
      {
        kind: 'comment',
        number: 1,
        url: url(1),
        body: 'Revived because these sub-issues are still open: #2, #3.',
      },
      {
        kind: 'setStatus',
        subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
        from: 'Done',
        to: 'In progress',
        lastChange,
      },
    ]);
  });

  test.each(['NOT_PLANNED', 'DUPLICATE'])(
    'leaves a parent closed as %s with open sub-issues closed, at Not done',
    reason => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              state: 'CLOSED',
              stateReason: reason,
              card: onCard(1, 'Not done'),
              subIssues: [{ number: 2, state: 'OPEN' }],
            }),
          ])
        )
      ).toEqual([]);
    }
  );

  test('leaves a closed parent whose sub-issues are all closed closed', () => {
    expect(
      planBoard(
        snapshot([
          issue(1, {
            state: 'CLOSED',
            stateReason: 'COMPLETED',
            card: onCard(1, 'Done'),
            subIssues: [{ number: 2, state: 'CLOSED' }],
          }),
        ])
      )
    ).toEqual([]);
  });

  describe('a parent the sync reopened for its sub-issues', () => {
    const reopenedBy = (actor: string, closedAs = 'COMPLETED') => ({
      actor,
      at: '2026-12-07T02:00:00Z',
      closedAs,
    });
    const parent = (overrides: Partial<IssueSnapshot> = {}) =>
      issue(1, {
        labels: ['ready-for-agent'],
        card: onCard(1, 'In review'),
        lastReopen: reopenedBy('dev-waymark-board'),
        subIssues: [
          { number: 2, state: 'CLOSED' },
          { number: 3, state: 'CLOSED' },
        ],
        ...overrides,
      });

    test('closes it as completed again once its last sub-issue closes', () => {
      expect(planBoard(snapshot([parent()]))).toEqual([
        { kind: 'close', number: 1, url: url(1), reason: 'completed' },
        {
          kind: 'setStatus',
          subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
          from: 'In review',
          to: 'Done',
          lastChange,
        },
      ]);
    });

    test('leaves it open while a sub-issue is still open', () => {
      expect(
        statusesOf([
          parent({
            subIssues: [
              { number: 2, state: 'CLOSED' },
              { number: 3, state: 'OPEN' },
            ],
          }),
          issue(3, { parent: 1, card: onCard(3, 'In progress'), pullRequests: [openDraft] }),
        ])
      ).toEqual(['#1 In progress']);
    });

    test.each([
      ['a person reopened it', { lastReopen: reopenedBy('IanDCarroll') }],
      [
        'the sync reopened it as a revival from Not done',
        { lastReopen: reopenedBy('dev-waymark-board', 'NOT_PLANNED') },
      ],
      ['it has no sub-issues', { subIssues: [] }],
      ['a person dragged it after the reopen', { card: dragged(1, 'In progress') }],
    ])('leaves it open when %s', (_, overrides) => {
      expect(
        planBoard(snapshot([parent(overrides)])).filter(change => change.kind === 'close')
      ).toEqual([]);
    });
  });

  describe('drags', () => {
    test('closes an open issue a person dragged to Not done as not planned', () => {
      expect(planBoard(snapshot([issue(1, { card: dragged(1, 'Not done') })]))).toEqual([
        { kind: 'close', number: 1, url: url(1), reason: 'not planned' },
      ]);
    });

    test('revives a closed not-planned issue a person dragged out of Not done', () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              state: 'CLOSED',
              stateReason: 'NOT_PLANNED',
              closedAt: '2026-12-07T02:00:00Z',
              labels: ['ready-for-agent'],
              pullRequests: [closedEarlier],
              card: dragged(1, 'Ready'),
            }),
          ])
        )
      ).toEqual([
        { kind: 'reopen', number: 1, url: url(1) },
        { kind: 'label', number: 1, url: url(1), label: 'revived' },
        { kind: 'comment', number: 1, url: url(1), body: 'Revived by @IanDCarroll' },
      ]);
    });

    test('puts back a drag made before the issue was closed as not planned', () => {
      expect(
        statusesOf([
          issue(1, {
            state: 'CLOSED',
            stateReason: 'NOT_PLANNED',
            closedAt: '2026-12-07T04:00:00Z',
            card: dragged(1, 'In progress'),
          }),
        ])
      ).toEqual(['#1 Not done']);
    });

    test('revives an open issue a person dragged out of Not done after its PR closed', () => {
      expect(
        planBoard(
          snapshot([issue(1, { pullRequests: [closedEarlier], card: dragged(1, 'Ready') })])
        )
      ).toEqual([
        { kind: 'label', number: 1, url: url(1), label: 'revived' },
        { kind: 'comment', number: 1, url: url(1), body: 'Revived by @IanDCarroll' },
        {
          kind: 'setStatus',
          subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
          from: 'Ready',
          to: 'Backlog',
          lastChange: dragged(1, 'Ready').lastChange,
        },
      ]);
    });

    test('puts back a drag made before the linked PR closed unmerged', () => {
      expect(
        statusesOf([
          issue(1, {
            pullRequests: [{ ...closedEarlier, closedAt: '2026-12-07T04:00:00Z' }],
            card: dragged(1, 'Backlog'),
          }),
        ])
      ).toEqual(['#1 Not done']);
    });

    test("doesn't revive a parent dragged out of Not done that its sub-issues hold there", () => {
      expect(
        planBoard(
          snapshot([
            issue(1, { subIssues: [{ number: 2, state: 'OPEN' }], card: dragged(1, 'Backlog') }),
            issue(2, { parent: 1, pullRequests: [closedEarlier], card: onCard(2, 'Not done') }),
          ])
        ).map(change => change.kind)
      ).toEqual(['setStatus']);
    });
  });

  describe('other drags', () => {
    test.each(['ready-for-agent', 'ready-for-human'])(
      'keeps an issue labelled %s that a person dragged to In progress there',
      label => {
        expect(
          planBoard(snapshot([issue(1, { labels: [label], card: dragged(1, 'In progress') })]))
        ).toEqual([]);
      }
    );

    test("puts back a drag to In progress of an issue that isn't ready", () => {
      expect(statusesOf([issue(1, { card: dragged(1, 'In progress') })])).toEqual(['#1 Backlog']);
    });

    test('puts a ready issue the App left at In progress back to Ready', () => {
      expect(
        statusesOf([issue(1, { labels: ['ready-for-agent'], card: onCard(1, 'In progress') })])
      ).toEqual(['#1 Ready']);
    });

    test.each(['Backlog', 'Ready', 'In review', 'Done', undefined] as const)(
      'puts back a drag of an issue to %s',
      status => {
        expect(
          statusesOf([issue(1, { pullRequests: [openDraft], card: dragged(1, status) })])
        ).toEqual(['#1 In progress']);
      }
    );

    test("doesn't close an issue the App left at Not done", () => {
      expect(
        planBoard(snapshot([issue(1, { card: onCard(1, 'Not done') })])).map(change => change.kind)
      ).toEqual(['setStatus']);
    });

    test('archives a draft card dragged to Not done', () => {
      expect(
        planBoard(snapshot([], [{ title: 'Dropped idea', card: dragged(5, 'Not done') }]))
      ).toEqual([{ kind: 'archive', subject: { draft: 'Dropped idea', itemId: 'PVTI_5' } }]);
    });

    test.each(['Ready', 'In progress', 'In review', 'Done'] as const)(
      'puts a draft card dragged to %s back to Backlog',
      status => {
        expect(statusesOf([], [{ title: 'An idea', card: dragged(5, status) }])).toEqual([
          'draft "An idea" Backlog',
        ]);
      }
    );

    test('leaves an issue labelled moves-manually alone whatever is dragged or reopened', () => {
      expect(
        planBoard(
          snapshot([
            issue(1, { labels: ['moves-manually'], card: dragged(1, 'Not done') }),
            issue(2, {
              labels: ['moves-manually'],
              state: 'CLOSED',
              stateReason: 'NOT_PLANNED',
              card: dragged(2, 'Ready'),
            }),
            issue(3, {
              labels: ['moves-manually'],
              lastReopen: {
                actor: 'IanDCarroll',
                at: '2026-12-07T03:00:00Z',
                closedAs: 'NOT_PLANNED',
              },
              card: onCard(3, 'Not done'),
            }),
          ])
        )
      ).toEqual([]);
    });
  });

  describe('revival', () => {
    const reopened = (actor: string, closedAs: string | null) => ({
      actor,
      at: '2026-12-07T03:00:00Z',
      closedAs,
    });

    test.each(['NOT_PLANNED', 'DUPLICATE'])(
      'revives an issue a person reopened after it was closed as %s',
      closedAs => {
        expect(
          planBoard(
            snapshot([
              issue(1, {
                lastReopen: reopened('IanDCarroll', closedAs),
                pullRequests: [closedEarlier],
                card: onCard(1, 'Not done'),
              }),
            ])
          )
        ).toEqual([
          { kind: 'label', number: 1, url: url(1), label: 'revived' },
          { kind: 'comment', number: 1, url: url(1), body: 'Revived by @IanDCarroll' },
          {
            kind: 'setStatus',
            subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
            from: 'Not done',
            to: 'Backlog',
            lastChange,
          },
        ]);
      }
    );

    test("doesn't revive an issue reopened before the sync last set its card", () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              lastReopen: reopened('IanDCarroll', 'NOT_PLANNED'),
              card: {
                itemId: 'PVTI_1',
                status: 'Backlog',
                lastChange: { actor: 'dev-waymark-board', at: '2026-12-07T04:00:00Z' },
                lastSyncAt: '2026-12-07T04:00:00Z',
              },
            }),
          ])
        )
      ).toEqual([]);
    });

    test.each([
      ['a card the sync has never set', { ...dragged(1, 'Backlog'), lastSyncAt: undefined }],
      ['no card on the board', undefined],
    ])("doesn't revive a reopened issue with %s", (_, card) => {
      expect(
        planBoard(
          snapshot([issue(1, { lastReopen: reopened('IanDCarroll', 'NOT_PLANNED'), card })])
        ).filter(change => change.kind !== 'setStatus')
      ).toEqual([]);
    });

    test("doesn't close an issue reopened since a person dragged it to Not done", () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              lastReopen: reopened('IanDCarroll', 'NOT_PLANNED'),
              card: dragged(1, 'Not done', '2026-12-07T02:00:00Z'),
            }),
          ])
        ).map(change => change.kind)
      ).toEqual(['label', 'comment', 'setStatus']);
    });

    test.each([
      ['a person reopened after it was closed as completed', reopened('IanDCarroll', 'COMPLETED')],
      ['the App reopened', reopened('dev-waymark-board', 'NOT_PLANNED')],
      [
        'the App reopened, as GitHub REST names it',
        reopened('dev-waymark-board[bot]', 'NOT_PLANNED'),
      ],
    ])("doesn't revive an issue %s", (_, lastReopen) => {
      expect(planBoard(snapshot([issue(1, { lastReopen })]))).toEqual([]);
    });

    test("doesn't revive a reopened issue again once it's been revived", () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              labels: ['revived'],
              lastReopen: reopened('IanDCarroll', 'NOT_PLANNED'),
              revivedAt: '2026-12-07T03:00:05Z',
            }),
          ])
        )
      ).toEqual([]);
    });

    test('ignores linked PRs closed before the revival, but not those closed after it', () => {
      const revivedAt = '2026-12-07T02:00:00Z';
      expect(
        statusesOf([
          issue(1, { revivedAt, card: onCard(1, 'Not done'), pullRequests: [closedEarlier] }),
          issue(2, {
            revivedAt,
            pullRequests: [closedEarlier, { ...closedEarlier, closedAt: '2026-12-07T05:00:00Z' }],
          }),
        ])
      ).toEqual(['#1 Backlog', '#2 Not done']);
    });

    test('takes `revived` off and puts it back to revive an issue revived before', () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              labels: ['revived'],
              revivedAt: '2026-12-07T00:00:00Z',
              pullRequests: [closedEarlier],
              card: dragged(1, 'Backlog'),
            }),
          ])
        )
      ).toEqual([
        { kind: 'unlabel', number: 1, url: url(1), label: 'revived' },
        { kind: 'label', number: 1, url: url(1), label: 'revived' },
        { kind: 'comment', number: 1, url: url(1), body: 'Revived by @IanDCarroll' },
      ]);
    });
  });

  describe('issue status', () => {
    /** An issue status nobody has changed since the card last moved. */
    const settled = (name: IssueStatus | undefined) => ({ name, changedAt: undefined });
    /** An issue status a person changed after the card last moved. */
    const changed = (name: IssueStatus) => ({ name, changedAt: '2026-12-07T05:00:00Z' });

    const issueStatusesOf = (issues: IssueSnapshot[]) =>
      planBoard(snapshot(issues)).flatMap(change =>
        change.kind === 'setIssueStatus'
          ? [`#${change.number} ${change.from ?? 'none'} → ${change.to}`]
          : []
      );

    test("sets an open issue's status to match the column the rules give its card", () => {
      expect(
        planBoard(
          snapshot([
            issue(1, {
              labels: ['ready-for-agent'],
              card: onCard(1, 'Backlog'),
              issueStatus: settled('Backlog'),
            }),
          ])
        )
      ).toEqual([
        {
          kind: 'setStatus',
          subject: { number: 1, url: url(1), itemId: 'PVTI_1' },
          from: 'Backlog',
          to: 'Ready',
          lastChange,
        },
        {
          kind: 'setIssueStatus',
          number: 1,
          url: url(1),
          issueId: 'I_1',
          from: 'Backlog',
          to: 'Todo',
        },
      ]);
    });

    test.each([
      ['Backlog', 'Backlog', []],
      ['In progress', 'In progress', []],
      ['In review', 'In review', []],
      ['Backlog', undefined, ['#1 none → Backlog']],
      ['Backlog', 'Todo', ['#1 Todo → Backlog']],
    ] as const)('an open issue at %s with the status %s gets %j', (column, name, expected) => {
      const pullRequests =
        column === 'In review' ? [openReview] : column === 'In progress' ? [openDraft] : [];
      expect(
        issueStatusesOf([
          issue(1, { pullRequests, card: onCard(1, column), issueStatus: settled(name) }),
        ])
      ).toEqual([...expected]);
    });

    test("leaves a closed issue's status, and an open one's at Not done, to GitHub", () => {
      expect(
        issueStatusesOf([
          issue(1, {
            state: 'CLOSED',
            card: onCard(1, 'Done'),
            issueStatus: settled('In progress'),
          }),
          issue(2, {
            pullRequests: [closedEarlier],
            card: onCard(2, 'Not done'),
            issueStatus: settled('In progress'),
          }),
        ])
      ).toEqual([]);
    });

    test("plans no issue status when the repo doesn't have them", () => {
      expect(issueStatusesOf([issue(1, { card: onCard(1, 'Ready') })])).toEqual([]);
    });

    test("doesn't set the status of an issue read only for its family and not on the board", () => {
      expect(
        issueStatusesOf([
          issue(1, { readForFamily: true, card: undefined, issueStatus: settled(undefined) }),
        ])
      ).toEqual([]);
    });

    test('sets the status of an issue it revives to its new column', () => {
      expect(
        issueStatusesOf([
          issue(1, {
            state: 'CLOSED',
            stateReason: 'NOT_PLANNED',
            lastReopen: undefined,
            card: dragged(1, 'Backlog'),
            closedAt: '2026-12-07T01:00:00Z',
            issueStatus: settled('Not planned'),
          }),
        ])
      ).toEqual(['#1 Not planned → Backlog']);
    });

    test('puts back a status a person changed that the rules overrule', () => {
      expect(
        planBoard(
          snapshot([issue(1, { card: onCard(1, 'Backlog'), issueStatus: changed('In review') })])
        ).map(change => change.kind === 'setIssueStatus' && `${change.from} → ${change.to}`)
      ).toEqual(['In review → Backlog']);
    });

    describe('treated as a drag', () => {
      test('claims a ready issue whose status a person set to In progress', () => {
        expect(
          planBoard(
            snapshot([
              issue(1, {
                labels: ['ready-for-agent'],
                card: onCard(1, 'Ready'),
                issueStatus: changed('In progress'),
              }),
            ])
          ).map(change => change.kind === 'setStatus' && change.to)
        ).toEqual(['In progress']);
      });

      test('keeps the claim once the sync has moved the card to In progress', () => {
        expect(
          planBoard(
            snapshot([
              issue(1, {
                labels: ['ready-for-agent'],
                card: onCard(1, 'In progress'),
                issueStatus: settled('In progress'),
              }),
            ])
          )
        ).toEqual([]);
      });

      test('drops the claim when a person sets the status back to Todo', () => {
        expect(
          statusesOf([
            issue(1, {
              labels: ['ready-for-agent'],
              card: dragged(1, 'In progress'),
              issueStatus: changed('Todo'),
            }),
          ])
        ).toEqual(['#1 Ready']);
      });

      test('revives an open issue at Not done whose status a person changed since', () => {
        expect(
          planBoard(
            snapshot([
              issue(1, {
                pullRequests: [closedEarlier],
                card: onCard(1, 'Not done'),
                issueStatus: changed('Todo'),
              }),
            ])
          ).filter(change => change.kind === 'comment')
        ).toEqual([
          { kind: 'comment', number: 1, url: url(1), body: 'Revived from its issue status' },
        ]);
      });

      test("doesn't count a status change from before the card's last move", () => {
        expect(
          planBoard(
            snapshot([
              issue(1, {
                pullRequests: [closedEarlier],
                card: onCard(1, 'Not done'),
                issueStatus: { name: 'Todo', changedAt: '2026-12-07T01:00:00Z' },
              }),
            ])
          )
        ).toEqual([]);
      });
    });

    describe('moves-manually', () => {
      const manual = (overrides: Partial<IssueSnapshot>) =>
        issue(1, { labels: ['moves-manually'], ...overrides });

      test("moves the card to the issue's status when the status changed last", () => {
        const planned = planBoard(
          snapshot([manual({ card: dragged(1, 'Ready'), issueStatus: changed('In review') })])
        );
        expect(planned.map(change => change.kind === 'setStatus' && change.to)).toEqual([
          'In review',
        ]);
      });

      test.each([
        ['Done', 'In progress', 'Done'],
        ['Not done', 'Todo', 'Not planned'],
        ['Ready', 'Done', 'Todo'],
        ['In progress', undefined, 'In progress'],
      ] as const)(
        'sets the status from a card a person moved to %s, even closing or reopening it',
        (column, name, to) => {
          expect(
            issueStatusesOf([
              manual({
                card: dragged(1, column, '2026-12-07T06:00:00Z'),
                issueStatus: settled(name),
              }),
            ])
          ).toEqual([`#1 ${name ?? 'none'} → ${to}`]);
        }
      );

      test('sets the status from the card when the card moved after the status changed', () => {
        expect(
          issueStatusesOf([
            manual({
              card: dragged(1, 'Done', '2026-12-07T06:00:00Z'),
              issueStatus: changed('Todo'),
            }),
          ])
        ).toEqual(['#1 Todo → Done']);
      });

      test('counts Duplicate as matching Not done', () => {
        expect(
          planBoard(
            snapshot([manual({ card: dragged(1, 'Not done'), issueStatus: settled('Duplicate') })])
          )
        ).toEqual([]);
      });
    });
  });
});
