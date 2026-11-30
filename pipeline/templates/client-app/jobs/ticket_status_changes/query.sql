-- One status change per status move in an issue's history, read from the latest raw version of
-- each issue, as the tickets job reads it. Statuses are named as they were then; their category
-- comes from the status's id, since a changelog names a status but not its category.

with latest as (
  select
    id,
    key,
    try_cast(json_extract_string(fields, '$.created') as timestamptz) as issue_created_at,
    changelog,
    _dlt_id
  from raw.jira_issues
  qualify row_number() over (
    partition by id
    order by
      try_cast(json_extract_string(fields, '$.updated') as timestamptz) desc nulls last,
      _dlt_load_id desc
  ) = 1
),

statuses as (
  select * from raw.jira_statuses
  qualify row_number() over (partition by id order by _dlt_load_id desc) = 1
),

-- Only an issue whose whole history was fetched: a time in status measured from a missing move
-- would be wrong, not just missing.
histories as (
  select latest.*, unnest(cast(json_extract(changelog, '$.histories') as json[])) as history
  from latest
  where try_cast(json_extract_string(changelog, '$.complete') as boolean)
),

moves as (
  select
    histories.id as issue_id,
    histories.key as ticket_key,
    histories.issue_created_at,
    histories._dlt_id,
    json_extract_string(history, '$.id') as history_id,
    try_cast(json_extract_string(history, '$.created') as timestamptz) as changed_at,
    json_extract_string(history, '$.author') as author,
    unnest(cast(json_extract(history, '$.items') as json[])) as item
  from histories
),

status_moves as (
  select
    * exclude (item),
    json_extract_string(item, '$.from') as from_id,
    json_extract_string(item, '$.fromString') as from_status,
    json_extract_string(item, '$.to') as to_id,
    json_extract_string(item, '$.toString') as to_status
  from moves
  where json_extract_string(item, '$.field') = 'status'
),

-- How long the issue sat in the status it left: since the move before, or since it was created.
timed as (
  select
    *,
    lag(changed_at) over (
      partition by issue_id order by changed_at, try_cast(history_id as bigint)
    ) as entered_at
  from status_moves
)

select
  stable_id('ticket_status_changes', move.history_id) as _row_id,
  list_concat(
    [source_ref('raw.jira_issues', move._dlt_id)],
    list_concat(
      case when from_status.id is not null
        then [source_ref('raw.jira_statuses', from_status._dlt_id)] else [] end,
      case when to_status.id is not null
        then [source_ref('raw.jira_statuses', to_status._dlt_id)] else [] end
    )
  ) as _sources,
  map {
    'name': [
      'raw.jira_issues.key',
      'raw.jira_issues.changelog:$.histories.items.fromString',
      'raw.jira_issues.changelog:$.histories.items.toString'
    ],
    'created_at': ['raw.jira_issues.changelog:$.histories.created'],
    'ticket_id': ['raw.jira_issues.id'],
    'ticket_key': ['raw.jira_issues.key'],
    'author': ['raw.jira_issues.changelog:$.histories.author'],
    'from_status': ['raw.jira_issues.changelog:$.histories.items.fromString'],
    'to_status': ['raw.jira_issues.changelog:$.histories.items.toString'],
    -- A status the client has mapped takes its group; any other, its category's name.
    'from_status_group': case
      when from_map.status_group is not null
        then ['raw.jira_issues.changelog:$.histories.items.fromString']
      else [
        'raw.jira_issues.changelog:$.histories.items.from',
        'raw.jira_statuses.id',
        'raw.jira_statuses.category_name'
      ]
    end,
    'to_status_group': case
      when to_map.status_group is not null
        then ['raw.jira_issues.changelog:$.histories.items.toString']
      else [
        'raw.jira_issues.changelog:$.histories.items.to',
        'raw.jira_statuses.id',
        'raw.jira_statuses.category_name'
      ]
    end,
    'from_category_key': [
      'raw.jira_issues.changelog:$.histories.items.from',
      'raw.jira_statuses.id',
      'raw.jira_statuses.category_key'
    ],
    'to_category_key': [
      'raw.jira_issues.changelog:$.histories.items.to',
      'raw.jira_statuses.id',
      'raw.jira_statuses.category_key'
    ],
    'hours_in_from_status': case
      when move.entered_at is not null then ['raw.jira_issues.changelog:$.histories.created']
      else ['raw.jira_issues.changelog:$.histories.created', 'raw.jira_issues.fields:$.created']
    end
  } as _fields,
  concat(move.ticket_key, ': ', move.from_status, ' → ', move.to_status) as name,
  iso_utc(move.changed_at) as created_at,
  stable_id('jira', move.issue_id) as ticket_id,
  move.ticket_key,
  move.author,
  move.from_status,
  move.to_status,
  coalesce(from_map.status_group, from_status.category_name) as from_status_group,
  coalesce(to_map.status_group, to_status.category_name) as to_status_group,
  from_status.category_key as from_category_key,
  to_status.category_key as to_category_key,
  round(
    date_diff('minute', coalesce(move.entered_at, move.issue_created_at), move.changed_at) / 60.0, 2
  ) as hours_in_from_status
from timed as move
left join statuses as from_status on from_status.id = move.from_id
left join statuses as to_status on to_status.id = move.to_id
left join params.status_map as from_map on from_map.status = move.from_status
left join params.status_map as to_map on to_map.status = move.to_status
where move.changed_at is not null
order by _row_id
