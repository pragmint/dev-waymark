import { describe, expect, test } from 'bun:test';
import {
  type EntityRow,
  FIELDS,
  type MetadataRow,
  minutesBetween,
  parseBigint,
  parseIsoUtc,
  roundTo,
  ticketLeadTime,
} from './ticketLeadTime';

function change(id: bigint, createdAt: string | null): EntityRow {
  return { _row_id: id, created_at: createdAt };
}

function meta(entityId: bigint, entityType: string, key: string, value: string): MetadataRow {
  return { entity_id: entityId, entity_type: entityType, key, value };
}

function link(id: bigint, ticketId: string, changeId: string): MetadataRow[] {
  return [
    meta(id, 'ticket_change_link', 'ticket_id', ticketId),
    meta(id, 'ticket_change_link', 'change_id', changeId),
    meta(id, 'ticket_change_link', 'ticket_key', 'not read'),
  ];
}

function merged(changeId: bigint, at: string): MetadataRow {
  return meta(changeId, 'change', 'merged_at', at);
}

describe('the SQL semantics it reproduces', () => {
  test('parseIsoUtc reads iso_utc text and nothing else, like try_cast', () => {
    expect(parseIsoUtc('2024-01-01T00:00:00Z')).toBe(Date.parse('2024-01-01T00:00:00Z'));
    expect(parseIsoUtc('2024-01-01T00:00:00Z~')).toBeNull();
    expect(parseIsoUtc('~perturbed~')).toBeNull();
    expect(parseIsoUtc(null)).toBeNull();
  });

  test('parseBigint reads an integer and nothing else, like try_cast', () => {
    expect(parseBigint('12')).toBe(12n);
    expect(parseBigint(' +12')).toBe(12n);
    expect(parseBigint('12~')).toBeNull();
    expect(parseBigint('~perturbed~')).toBeNull();
    expect(parseBigint(null)).toBeNull();
  });

  test('roundTo rounds half away from zero, like round', () => {
    expect(roundTo(1.25, 1)).toBe(1.3);
    expect(roundTo(-1.25, 1)).toBe(-1.3);
  });

  test('minutesBetween counts minute boundaries, like date_diff', () => {
    const at = (time: string) => Date.parse(`2024-01-01T${time}Z`);
    expect(minutesBetween(at('00:00:59'), at('00:01:00'))).toBe(1);
    expect(minutesBetween(at('00:00:00'), at('00:00:59'))).toBe(0);
  });
});

describe('ticketLeadTime', () => {
  const rows = ticketLeadTime(
    [
      change(10n, '2024-01-01T00:00:00Z'),
      change(11n, '2024-01-01T02:00:00Z'),
      change(12n, '2024-01-03T00:00:00Z'),
      // A change whose opening isn't a time still counts, but not toward the first opening.
      change(13n, 'soon'),
    ],
    [
      ...link(100n, '1', '10'),
      ...link(101n, '1', '11'),
      ...link(102n, '2', '12'),
      ...link(103n, '3', '13'),
      // A link whose change isn't among the entities is dropped, as by an inner join.
      ...link(104n, '4', '99'),
      // A link whose ticket id isn't a number names no ticket.
      ...link(105n, 'KAFKA-1', '10'),
      merged(10n, '2024-01-01T01:00:00Z'),
      merged(11n, '2024-01-01T03:30:00Z'),
      // Change 12 hasn't merged.
    ]
  );
  const byTicket = new Map(rows.map(row => [row._row_id, row]));

  test('adds a row to each ticket a link names, in ticket id order', () => {
    expect(rows.map(row => row._row_id)).toEqual([1n, 2n, 3n]);
  });

  test('takes the first opening to the last merge as the lead time', () => {
    expect(byTicket.get(1n)).toMatchObject({
      change_count: 2n,
      first_change_at: Date.parse('2024-01-01T00:00:00Z'),
      last_merged_at: Date.parse('2024-01-01T03:30:00Z'),
      lead_time_hours: 3.5,
    });
  });

  test('has no lead time until a change has merged, or without an opening', () => {
    expect(byTicket.get(2n)).toMatchObject({ change_count: 1n, lead_time_hours: null });
    expect(byTicket.get(2n)?.last_merged_at).toBeNull();
    expect(byTicket.get(3n)).toMatchObject({ first_change_at: null, lead_time_hours: null });
  });

  test('cites its links, then their changes, each in id order', () => {
    expect(byTicket.get(1n)?._sources).toEqual([
      { table: 'entities', row_id: '100' },
      { table: 'entities', row_id: '101' },
      { table: 'entities', row_id: '10' },
      { table: 'entities', row_id: '11' },
    ]);
  });

  test('declares the same _fields as the SQL job', () => {
    expect(rows.map(row => row._fields)).toEqual([FIELDS, FIELDS, FIELDS]);
  });

  test('counts a change once per merge time it has, as the join does', () => {
    const [row] = ticketLeadTime(
      [change(10n, '2024-01-01T00:00:00Z')],
      [
        ...link(100n, '1', '10'),
        merged(10n, '2024-01-01T01:00:00Z'),
        merged(10n, '2024-01-01T02:00:00Z'),
      ]
    );
    expect(row).toMatchObject({ change_count: 2n, lead_time_hours: 2 });
  });
});
