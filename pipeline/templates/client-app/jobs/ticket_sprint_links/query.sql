-- A sprint's issues are fetched whole on every run, with the sprint. An issue taken out of a
-- sprint only shows as its absence from the sprint's latest fetch, so a sprint's issues are the
-- ones fetched in the same load as its latest version, never an older load's.
with latest_sprints as (
  select id, _dlt_id, _dlt_load_id from raw.jira_sprints
  qualify row_number() over (partition by id order by _dlt_load_id desc) = 1
),

members as (
  select distinct on (members.sprint_id, members.issue_id)
    members.sprint_id,
    members.issue_id,
    members._dlt_id,
    sprints._dlt_id as sprint_dlt_id
  from raw.jira_sprint_issues as members
  inner join latest_sprints as sprints
    on sprints.id = members.sprint_id and sprints._dlt_load_id = members._dlt_load_id
  order by members.sprint_id, members.issue_id, members._dlt_id
),

-- Joined by entity id, which already picks the sprint's or the ticket's metadata.
sprint_dates as (
  select
    entity_id as sprint_id,
    max(value) filter ("key" = 'state') as state,
    try_cast(max(value) filter ("key" = 'start_at') as timestamptz) as start_at,
    try_cast(max(value) filter ("key" = 'end_at') as timestamptz) as end_at,
    try_cast(max(value) filter ("key" = 'completed_at') as timestamptz) as completed_at
  from entity_metadata
  where "key" in ('state', 'start_at', 'end_at', 'completed_at')
  group by entity_id
),

resolutions as (
  select entity_id as ticket_id, try_cast(value as timestamptz) as resolved_at
  from entity_metadata
  where "key" = 'resolved_at'
)

select
  stable_id('ticket_sprint_links', concat_ws(':', member.sprint_id, member.issue_id)) as _row_id,
  [
    source_ref('raw.jira_sprint_issues', member._dlt_id),
    source_ref('raw.jira_sprints', member.sprint_dlt_id),
    source_ref('entities', sprints._row_id),
    source_ref('entities', tickets._row_id)
  ] as _sources,
  map {
    'name': [
      'raw.jira_sprint_issues.sprint_id',
      'raw.jira_sprint_issues.issue_id',
      'entities[type=ticket].name',
      'entities[type=sprint].name'
    ],
    'created_at': ['raw.jira_sprint_issues.sprint_id', 'entities[type=sprint].created_at'],
    'ticket_id': ['raw.jira_sprint_issues.issue_id', 'entities[type=ticket]._row_id'],
    'sprint_id': ['raw.jira_sprint_issues.sprint_id', 'entities[type=sprint]._row_id'],
    'ticket_key': ['raw.jira_sprint_issues.issue_id', 'entities[type=ticket].name'],
    'sprint_name': ['raw.jira_sprint_issues.sprint_id', 'entities[type=sprint].name'],
    'sprint_state': ['raw.jira_sprint_issues.sprint_id', 'entities[type=sprint].state'],
    -- Resolved between the sprint's start and its completion, or its planned end while it runs.
    -- None for a sprint that hasn't started.
    'done_in_sprint': case
      when dates.start_at is null then []
      else flatten([
        [
          'raw.jira_sprint_issues.sprint_id',
          'raw.jira_sprint_issues.issue_id',
          'entities[type=ticket].resolved_at',
          'entities[type=sprint].start_at'
        ],
        case when dates.completed_at is not null
          then ['entities[type=sprint].completed_at']
          else ['entities[type=sprint].end_at'] end
      ])
    end
  } as _fields,
  concat(tickets.name, ' in ', sprints.name) as name,
  sprints.created_at,
  tickets._row_id as ticket_id,
  sprints._row_id as sprint_id,
  tickets.name as ticket_key,
  sprints.name as sprint_name,
  dates.state as sprint_state,
  case when dates.start_at is not null then coalesce(
    resolutions.resolved_at >= dates.start_at
      and resolutions.resolved_at <= coalesce(dates.completed_at, dates.end_at),
    false
  ) end as done_in_sprint
from members as member
inner join entities as sprints
  on sprints.type = 'sprint' and sprints._row_id = stable_id('sprints', member.sprint_id)
inner join entities as tickets
  on tickets.type = 'ticket' and tickets._row_id = stable_id('jira', member.issue_id)
left join sprint_dates as dates on dates.sprint_id = sprints._row_id
left join resolutions on resolutions.ticket_id = tickets._row_id
order by _row_id
