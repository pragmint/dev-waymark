-- One sprint per Jira sprint, the latest raw version of each. Sprints are fetched whole on every
-- run, so the latest load has each sprint's current state. A sprint shared by two boards is
-- fetched for both, and is still one sprint.
with latest as (
  select
    *,
    try_cast(created_at as timestamptz) as created,
    try_cast(start_at as timestamptz) as started
  from raw.jira_sprints
  qualify row_number() over (partition by id order by _dlt_load_id desc) = 1
)

select
  stable_id('sprints', id) as _row_id,
  [source_ref('raw.jira_sprints', _dlt_id)] as _sources,
  map {
    'name': ['raw.jira_sprints.name'],
    -- Jira Cloud dates a sprint when it's created; Jira Server only once it starts.
    'created_at': case
      when created is not null then ['raw.jira_sprints.created_at']
      else ['raw.jira_sprints.start_at']
    end,
    'source_id': ['raw.jira_sprints.id'],
    'state': ['raw.jira_sprints.state'],
    'goal': ['raw.jira_sprints.goal'],
    'board_id': ['raw.jira_sprints.origin_board_id'],
    'start_at': ['raw.jira_sprints.start_at'],
    'end_at': ['raw.jira_sprints.end_at'],
    'completed_at': ['raw.jira_sprints.completed_at']
  } as _fields,
  name,
  iso_utc(coalesce(created, started)) as created_at,
  cast(id as varchar) as source_id,
  state,
  goal,
  cast(origin_board_id as varchar) as board_id,
  started as start_at,
  try_cast(end_at as timestamptz) as end_at,
  try_cast(completed_at as timestamptz) as completed_at
from latest
-- An entity needs a date, and a future sprint on Jira Server has none until it starts.
where coalesce(created, started) is not null and name is not null and name <> ''
order by _row_id
