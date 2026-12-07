import { describe, expect, test } from 'bun:test';
import { boardSummary } from './boardSummary';
import type { PlannedChange } from './planBoard';

const url = 'https://github.com/pragmint/dev-waymark/issues/66';

const changes: PlannedChange[] = [
  { kind: 'reopen', number: 66, url },
  {
    kind: 'comment',
    number: 66,
    url,
    body: 'Revived because these sub-issues are still open: #68.',
  },
  {
    kind: 'setStatus',
    subject: { number: 66, url, itemId: 'PVTI_66' },
    from: 'Done',
    to: 'Ready',
    lastChange: { actor: 'IanDCarroll', at: '2026-12-07T01:37:27Z' },
  },
  {
    kind: 'setStatus',
    subject: { number: 67, url: url.replace('66', '67'), itemId: undefined },
    from: undefined,
    to: 'Backlog',
    lastChange: undefined,
  },
  {
    kind: 'setStatus',
    subject: { draft: 'An idea', itemId: 'PVTI_d' },
    from: 'Ready',
    to: 'Backlog',
    lastChange: { actor: undefined, at: '2026-12-06T10:00:00Z' },
  },
  {
    kind: 'setStatus',
    subject: { number: 68, url: url.replace('66', '68'), itemId: 'PVTI_68' },
    from: undefined,
    to: 'Ready',
    lastChange: undefined,
  },
  {
    kind: 'setStatus',
    subject: { draft: 'No Status yet', itemId: 'PVTI_e' },
    from: undefined,
    to: 'Backlog',
    lastChange: undefined,
  },
];

describe('boardSummary', () => {
  test('lists each planned change with who last set the card and when', () => {
    expect(boardSummary(changes, false)).toBe(
      [
        '### Sync the board: 7 change(s)',
        `- Did reopen ${url}`,
        `- Did comment on ${url}: Revived because these sub-issues are still open: #68.`,
        `- Did move ${url}: Done → Ready, last set by IanDCarroll at 2026-12-07T01:37:27Z`,
        '- Did move https://github.com/pragmint/dev-waymark/issues/67: not on the board → Backlog',
        '- Did move draft "An idea": Ready → Backlog, last set by someone unknown at 2026-12-06T10:00:00Z',
        '- Did move https://github.com/pragmint/dev-waymark/issues/68: no Status → Ready',
        '- Did move draft "No Status yet": no Status → Backlog',
      ].join('\n')
    );
  });

  test('says a dry run would make the changes', () => {
    expect(boardSummary(changes.slice(0, 1), true)).toBe(
      ['### Sync the board: 1 change(s) (dry run)', `- Would reopen ${url}`].join('\n')
    );
  });

  test('says when there is nothing to change', () => {
    expect(boardSummary([], false)).toBe('### Sync the board: 0 change(s)');
  });

  test('names the issue changes a drag, revival or issue status brings', () => {
    expect(
      boardSummary(
        [
          { kind: 'close', number: 66, url, reason: 'not planned' },
          { kind: 'close', number: 66, url, reason: 'completed' },
          { kind: 'unlabel', number: 66, url, label: 'revived' },
          { kind: 'label', number: 66, url, label: 'revived' },
          { kind: 'archive', subject: { draft: 'Dropped idea', itemId: 'PVTI_d' } },
          { kind: 'setIssueStatus', number: 66, url, issueId: 'I_66', from: undefined, to: 'Todo' },
          { kind: 'setIssueStatus', number: 66, url, issueId: 'I_66', from: 'Todo', to: 'Done' },
        ],
        true
      )
    ).toBe(
      [
        '### Sync the board: 7 change(s) (dry run)',
        `- Would close ${url} as not planned`,
        `- Would close ${url} as completed`,
        `- Would take the revived label off ${url}`,
        `- Would label ${url} revived`,
        '- Would archive draft "Dropped idea"',
        `- Would set the issue status of ${url}: none → Todo`,
        `- Would set the issue status of ${url}: Todo → Done`,
      ].join('\n')
    );
  });
});
