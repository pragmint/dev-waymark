import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueSnapshot, Snapshot } from './boardSnapshot';
import { planBoard, type Subject } from './planBoard';

const url = (number: number) => `https://github.com/pragmint/dev-waymark/issues/${number}`;

const lastChange = { actor: 'IanDCarroll', at: '2026-12-07T01:37:27Z' };

function issue(number: number, overrides: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    number,
    url: url(number),
    state: 'OPEN',
    stateReason: null,
    labels: [],
    parent: null,
    subIssues: [],
    pullRequests: [],
    card: { itemId: `PVTI_${number}`, status: 'Backlog', lastChange },
    ...overrides,
  };
}

const onCard = (number: number, status: BoardStatus | undefined) => ({
  itemId: `PVTI_${number}`,
  status,
  lastChange,
});

const openReview = { number: 9, state: 'OPEN' as const, isDraft: false };
const openDraft = { number: 8, state: 'OPEN' as const, isDraft: true };

const snapshot = (issues: IssueSnapshot[], drafts: Snapshot['drafts'] = []): Snapshot => ({
  issues,
  drafts,
});

const statusesOf = (issues: IssueSnapshot[], drafts: Snapshot['drafts'] = []) =>
  planBoard(snapshot(issues, drafts)).flatMap(change =>
    change.kind === 'setStatus' ? [`${nameOf(change.subject)} ${change.to}`] : []
  );

const nameOf = (subject: Subject) =>
  'draft' in subject ? `draft "${subject.draft}"` : `#${subject.number}`;

describe('planBoard', () => {
  test('moves an open issue with nothing else to it to Backlog', () => {
    expect(planBoard(snapshot([issue(1, { card: onCard(1, 'Ready') })]))).toEqual([
      {
        kind: 'setStatus',
        subject: { number: 1, url: url(1) },
        itemId: 'PVTI_1',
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
    const openPullRequest = { number: 9, state: 'OPEN' as const, isDraft: false };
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
            { number: 8, state: 'OPEN', isDraft: true },
            { number: 9, state: 'OPEN', isDraft: false },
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
            { number: 8, state: 'OPEN', isDraft: true },
            { number: 7, state: 'CLOSED', isDraft: false },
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
          pullRequests: [{ number: 7, state: 'CLOSED', isDraft: false }],
        }),
      ])
    ).toEqual(['#1 Not done']);
  });

  test('gives an open issue with only merged PRs its label Status', () => {
    expect(
      statusesOf([
        issue(1, {
          labels: ['ready-for-agent'],
          pullRequests: [{ number: 7, state: 'MERGED', isDraft: false }],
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
          pullRequests: [{ number: 7, state: 'CLOSED', isDraft: false }],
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
        subject: { number: 1, url: url(1) },
        itemId: 'PVTI_1',
        from: 'Done',
        to: 'In progress',
        lastChange,
      },
    ]);
  });

  test('revives a parent closed as not planned too', () => {
    const changes = planBoard(
      snapshot([
        issue(1, {
          state: 'CLOSED',
          stateReason: 'NOT_PLANNED',
          subIssues: [{ number: 2, state: 'OPEN' }],
        }),
      ])
    );
    expect(changes.map(change => change.kind)).toEqual(['reopen', 'comment']);
  });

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
});
