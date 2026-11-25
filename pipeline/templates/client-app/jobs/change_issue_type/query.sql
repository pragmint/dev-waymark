-- Each link's ticket and change, from the link's metadata.
with links as (
  select
    entity_id as link_id,
    try_cast(max(value) filter ("key" = 'ticket_id') as bigint) as ticket_id,
    try_cast(max(value) filter ("key" = 'change_id') as bigint) as change_id
  from entity_metadata
  where entity_type = 'ticket_change_link' and "key" in ('ticket_id', 'change_id')
  group by entity_id
),

issue_types as (
  select entity_id as ticket_id, value as issue_type
  from entity_metadata
  where entity_type = 'ticket' and "key" = 'issue_type'
)

-- Each row adds to the change whose id is its _row_id. Which issue type a pull request with
-- tickets of several types counts as is this client's rule: here, Mixed.
select
  links.change_id as _row_id,
  list_concat(
    list(source_ref('entities', links.link_id) order by links.link_id),
    list(source_ref('entities', issue_types.ticket_id) order by issue_types.ticket_id)
  ) as _sources,
  map {
    'ticket_issue_type': [
      'entities[type=ticket_change_link].ticket_id',
      'entities[type=ticket_change_link].change_id',
      'entities[type=ticket].issue_type'
    ]
  } as _fields,
  case count(distinct issue_types.issue_type)
    when 1 then any_value(issue_types.issue_type)
    else 'Mixed'
  end as ticket_issue_type
from links
inner join issue_types on issue_types.ticket_id = links.ticket_id
where links.change_id is not null
group by links.change_id
order by _row_id
