-- Each link's ticket, from its metadata.
with links as (
  select entity_id as link_id, try_cast(value as bigint) as ticket_id
  from entity_metadata
  where "key" = 'ticket_id'
)

-- Each row adds to the ticket whose id is its _row_id.
select
  ticket_id as _row_id,
  list(source_ref('entities', link_id) order by link_id) as _sources,
  map {
    'sprint_count': ['entities.ticket_id', 'entities._row_id']
  } as _fields,
  count(*) as sprint_count
from links
where ticket_id is not null
group by ticket_id
order by _row_id
