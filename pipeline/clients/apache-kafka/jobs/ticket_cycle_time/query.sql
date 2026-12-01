-- Each status change's ticket and the status categories it moved between, from its metadata.
-- Categories are Jira's own keys (new, indeterminate, done), the same in every language and for
-- every client, so starting and finishing mean the same thing everywhere.
with moves as (
  select
    entity_id as move_id,
    try_cast(max(value) filter ("key" = 'ticket_id') as bigint) as ticket_id,
    max(value) filter ("key" = 'from_category_key') as from_key,
    max(value) filter ("key" = 'to_category_key') as to_key
  from entity_metadata
  where "key" in ('ticket_id', 'from_category_key', 'to_category_key')
  group by entity_id
),

dated as (
  select moves.*, try_cast(changes.created_at as timestamptz) as changed_at
  from moves
  inner join entities as changes on changes._row_id = moves.move_id
  where moves.ticket_id is not null
),

cycles as (
  select
    ticket_id,
    list(source_ref('entities', move_id) order by move_id) as refs,
    min(changed_at) filter (to_key = 'indeterminate') as started_at,
    -- Finished only while the ticket's latest move left it done: a reopened ticket isn't.
    case when arg_max(to_key, changed_at) = 'done'
      then max(changed_at) filter (to_key = 'done')
    end as finished_at,
    count(*) filter (from_key = 'done' and to_key is distinct from 'done') as reopened_count,
    count(*) filter (from_key = 'indeterminate' and to_key = 'new') as returned_to_todo_count
  from dated
  group by ticket_id
)

-- Each row adds to the ticket whose id is its _row_id.
select
  ticket_id as _row_id,
  refs as _sources,
  map {
    'started_at': [
      'entities.ticket_id',
      'entities.to_category_key',
      'entities.created_at'
    ],
    'finished_at': [
      'entities.ticket_id',
      'entities.to_category_key',
      'entities.created_at'
    ],
    -- Started to finished; none until both happened, in that order.
    'cycle_time_hours': [
      'entities.ticket_id',
      'entities.to_category_key',
      'entities.created_at'
    ],
    'reopened_count': [
      'entities.ticket_id',
      'entities.from_category_key',
      'entities.to_category_key'
    ],
    'returned_to_todo_count': [
      'entities.ticket_id',
      'entities.from_category_key',
      'entities.to_category_key'
    ]
  } as _fields,
  started_at,
  finished_at,
  case when finished_at >= started_at
    then round(date_diff('minute', started_at, finished_at) / 60.0, 2)
  end as cycle_time_hours,
  reopened_count,
  returned_to_todo_count
from cycles
order by _row_id
