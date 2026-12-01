-- Each review's change, reviewer and state, from its metadata.
with reviews as (
  select
    entity_id as review_id,
    try_cast(max(value) filter ("key" = 'change_id') as bigint) as change_id,
    max(value) filter ("key" = 'reviewer') as reviewer,
    max(value) filter ("key" = 'state') as state
  from entity_metadata
  where entity_type = 'change_review' and "key" in ('change_id', 'reviewer', 'state')
  group by entity_id
),

activity as (
  select
    reviews.change_id,
    list_concat(
      list(source_ref('entities', reviews.review_id) order by reviews.review_id),
      [source_ref('entities', any_value(changes._row_id))]
    ) as refs,
    count(*) as review_count,
    count(distinct reviews.reviewer) as reviewer_count,
    min(try_cast(submitted.created_at as timestamptz)) as first_review_at,
    min(try_cast(submitted.created_at as timestamptz)) filter (reviews.state = 'APPROVED')
      as first_approved_at,
    count(*) filter (reviews.state = 'CHANGES_REQUESTED') as changes_requested_count,
    try_cast(any_value(changes.created_at) as timestamptz) as opened_at
  from reviews
  inner join entities as submitted on submitted._row_id = reviews.review_id
  inner join entities as changes
    on changes.type = 'change' and changes._row_id = reviews.change_id
  group by reviews.change_id
)

-- Each row adds to the change whose id is its _row_id.
select
  change_id as _row_id,
  refs as _sources,
  map {
    'review_count': ['entities[type=change_review].change_id', 'entities[type=change]._row_id'],
    'reviewer_count': [
      'entities[type=change_review].change_id',
      'entities[type=change_review].reviewer',
      'entities[type=change]._row_id'
    ],
    'first_review_at': [
      'entities[type=change_review].change_id',
      'entities[type=change_review].created_at',
      'entities[type=change]._row_id'
    ],
    'first_approved_at': [
      'entities[type=change_review].change_id',
      'entities[type=change_review].created_at',
      'entities[type=change_review].state',
      'entities[type=change]._row_id'
    ],
    'changes_requested_count': [
      'entities[type=change_review].change_id',
      'entities[type=change_review].state',
      'entities[type=change]._row_id'
    ],
    -- Opened to first reviewed.
    'hours_to_first_review': [
      'entities[type=change_review].change_id',
      'entities[type=change_review].created_at',
      'entities[type=change].created_at'
    ]
  } as _fields,
  review_count,
  reviewer_count,
  first_review_at,
  first_approved_at,
  changes_requested_count,
  round(date_diff('minute', opened_at, first_review_at) / 60.0, 2) as hours_to_first_review
from activity
order by _row_id
