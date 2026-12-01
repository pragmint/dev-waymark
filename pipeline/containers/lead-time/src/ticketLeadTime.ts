// Each linked ticket's changes and lead time, added to the ticket as metadata: the shared SQL job
// in pipeline/jobs/ticket_lead_time, in TypeScript.
import { type Fields, type SourceRef, sourceRef } from './contract';

/** The columns of an `entities` row this job reads: a link's or a change's. */
export type EntityRow = {
  _row_id: bigint;
  created_at: string | null;
};

/** The columns of an `entity_metadata` row this job reads. */
export type MetadataRow = {
  /** Null only when verify perturbs it; such rows still group together, as SQL's `group by`. */
  entity_id: bigint | null;
  entity_type: string | null;
  key: string | null;
  value: string | null;
};

export type TicketLeadTimeRow = {
  /** The ticket's id: each row adds to the ticket it names. */
  _row_id: bigint;
  _sources: SourceRef[];
  _fields: Fields;
  change_count: bigint;
  /** Milliseconds since the epoch, written as a timestamp. */
  first_change_at: number | null;
  last_merged_at: number | null;
  lead_time_hours: number | null;
};

// A link names its ticket and change in its metadata, and the change it names is the one whose
// values count.
const LINK_REFS = [
  'entities[type=ticket_change_link].ticket_id',
  'entities[type=ticket_change_link].change_id',
];
export const FIELDS: Fields = {
  change_count: [...LINK_REFS, 'entities[type=change]._row_id'],
  first_change_at: [...LINK_REFS, 'entities[type=change].created_at'],
  last_merged_at: [...LINK_REFS, 'entities[type=change].merged_at'],
  // First pull request opened to last one merged; none until one has merged.
  lead_time_hours: [
    ...LINK_REFS,
    'entities[type=change].created_at',
    'entities[type=change].merged_at',
  ],
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
// What `try_cast(... as bigint)` reads of the ids a link holds; verify's changes ('12~',
// '~perturbed~') read as null either way.
const INTEGER = /^\s*[+-]?\d+\s*$/;
const MINUTE = 60_000;

/** `iso_utc` text as milliseconds, or null for anything else, like SQL's `try_cast`. */
export function parseIsoUtc(text: string | null): number | null {
  if (text === null || !ISO_UTC.test(text)) {
    return null;
  }
  const millis = Date.parse(text);
  return Number.isNaN(millis) ? null : millis;
}

/** An integer written as text, or null for anything else, like `try_cast(... as bigint)`. */
export function parseBigint(text: string | null): bigint | null {
  return text !== null && INTEGER.test(text) ? BigInt(text.trim()) : null;
}

/** Rounded half away from zero, as SQL's `round(x, digits)`. */
export function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return (Math.sign(value) * Math.round(Math.abs(value) * scale)) / scale;
}

/** The minute boundaries between two times, as SQL's `date_diff('minute', from, to)`. */
export function minutesBetween(from: number, to: number): number {
  return Math.floor(to / MINUTE) - Math.floor(from / MINUTE);
}

const byId = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** The larger of two texts, as SQL's `max` over text; null only when both are. */
function maxText(a: string | null, b: string | null): string | null {
  if (a === null) {
    return b;
  }
  return b === null || a >= b ? a : b;
}

type Link = { id: bigint | null; ticketId: bigint | null; changeId: bigint | null };

/** Each link's ticket and change, from the link's metadata. */
function links(metadata: MetadataRow[]): Link[] {
  const perLink = new Map<bigint | null, { ticket: string | null; change: string | null }>();
  for (const row of metadata) {
    if (row.entity_type !== 'ticket_change_link') {
      continue;
    }
    if (row.key !== 'ticket_id' && row.key !== 'change_id') {
      continue;
    }
    const link = perLink.get(row.entity_id) ?? { ticket: null, change: null };
    if (row.key === 'ticket_id') {
      link.ticket = maxText(link.ticket, row.value);
    } else {
      link.change = maxText(link.change, row.value);
    }
    perLink.set(row.entity_id, link);
  }
  return [...perLink].map(([id, link]) => ({
    id,
    ticketId: parseBigint(link.ticket),
    changeId: parseBigint(link.change),
  }));
}

/** Each change's merge times, one per `merged_at` row. */
function merges(metadata: MetadataRow[]): Map<bigint, (number | null)[]> {
  const perChange = new Map<bigint, (number | null)[]>();
  for (const row of metadata) {
    if (row.entity_type !== 'change' || row.key !== 'merged_at' || row.entity_id === null) {
      continue;
    }
    const times = perChange.get(row.entity_id) ?? [];
    times.push(parseIsoUtc(row.value));
    perChange.set(row.entity_id, times);
  }
  return perChange;
}

/** One link joined to its change and one of its merges, as the SQL job's join makes them. */
type Joined = {
  linkId: bigint | null;
  changeId: bigint;
  created: number | null;
  merged: number | null;
};

function summarize(ticketId: bigint, rows: Joined[]): TicketLeadTimeRow {
  const created = rows.map(row => row.created).filter(time => time !== null);
  const merged = rows.map(row => row.merged).filter(time => time !== null);
  const first = created.length === 0 ? null : Math.min(...created);
  const last = merged.length === 0 ? null : Math.max(...merged);
  const linkRefs = rows
    .map(row => row.linkId)
    .filter(id => id !== null)
    .sort(byId)
    .map(id => sourceRef('entities', id));
  const changeRefs = rows
    .map(row => row.changeId)
    .sort(byId)
    .map(id => sourceRef('entities', id));
  return {
    _row_id: ticketId,
    _sources: [...linkRefs, ...changeRefs],
    _fields: FIELDS,
    change_count: BigInt(rows.length),
    first_change_at: first,
    last_merged_at: last,
    lead_time_hours:
      first === null || last === null ? null : roundTo(minutesBetween(first, last) / 60, 2),
  };
}

/** One row per ticket a link names, with its changes' count, first opening, last merge and the
 * lead time between them, in ticket id order. */
export function ticketLeadTime(
  entities: EntityRow[],
  metadata: MetadataRow[]
): TicketLeadTimeRow[] {
  const created = new Map<bigint, (string | null)[]>();
  for (const entity of entities) {
    created.set(entity._row_id, [...(created.get(entity._row_id) ?? []), entity.created_at]);
  }
  const mergesOf = merges(metadata);
  const perTicket = new Map<bigint, Joined[]>();
  for (const link of links(metadata)) {
    // A link with no ticket still joins in SQL, but its group is dropped, so skip it here.
    if (link.ticketId === null || link.changeId === null) {
      continue;
    }
    const changeId = link.changeId;
    for (const createdAt of created.get(changeId) ?? []) {
      // A left join: a change with no merge still counts, once.
      for (const merged of mergesOf.get(changeId) ?? [null]) {
        const rows = perTicket.get(link.ticketId) ?? [];
        rows.push({ linkId: link.id, changeId, created: parseIsoUtc(createdAt), merged });
        perTicket.set(link.ticketId, rows);
      }
    }
  }
  return [...perTicket]
    .sort(([a], [b]) => byId(a, b))
    .map(([ticketId, rows]) => summarize(ticketId, rows));
}
