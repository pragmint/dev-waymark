import type { PlannedChange, CardRef } from './planBoard';

/** The run's report: one line per change, with who last set the card and when. */
export function boardSummary(changes: PlannedChange[], dryRun: boolean): string {
  const verb = dryRun ? 'Would' : 'Did';
  const heading = `### Sync the board: ${changes.length} change(s)${dryRun ? ' (dry run)' : ''}`;
  return [heading, ...changes.map(change => `- ${verb} ${describe(change)}`)].join('\n');
}

function describe(change: PlannedChange): string {
  switch (change.kind) {
    case 'close':
      return `close ${change.url} as ${change.reason}`;
    case 'reopen':
      return `reopen ${change.url}`;
    case 'label':
      return `label ${change.url} ${change.label}`;
    case 'unlabel':
      return `take the ${change.label} label off ${change.url}`;
    case 'archive':
      return `archive ${nameOf(change.subject)}`;
    case 'comment':
      return `comment on ${change.url}: ${change.body}`;
    case 'setIssueStatus':
      return `set the issue status of ${change.url}: ${change.from ?? 'none'} → ${change.to}`;
    case 'setStatus': {
      const from =
        change.subject.itemId === undefined ? 'not on the board' : (change.from ?? 'no Status');
      return `move ${nameOf(change.subject)}: ${from} → ${change.to}${lastSet(change)}`;
    }
  }
}

function nameOf(subject: CardRef): string {
  return 'draft' in subject ? `draft "${subject.draft}"` : subject.url;
}

function lastSet(change: Extract<PlannedChange, { kind: 'setStatus' }>): string {
  if (change.lastChange === undefined) {
    return '';
  }
  const who = change.lastChange.actor ?? 'someone unknown';
  return `, last set by ${who} at ${change.lastChange.at}`;
}
