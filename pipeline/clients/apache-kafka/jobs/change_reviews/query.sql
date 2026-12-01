-- One review per submitted pull request review, the latest raw version of each: a review's state
-- can change after it's submitted, when it's dismissed. Its change is the pull request it
-- reviews, whose id the changes job makes from the pull request's id.
with latest as (
  select * from raw.github_reviews
  qualify row_number() over (partition by id order by _dlt_load_id desc) = 1
)

select
  stable_id('change_reviews', review.id) as _row_id,
  [source_ref('raw.github_reviews', review._dlt_id), source_ref('entities', changes._row_id)]
    as _sources,
  map {
    -- With no author too: one would change the name.
    'name': ['entities.name', 'raw.github_reviews.author'],
    'created_at': ['raw.github_reviews.submitted_at'],
    'source_id': ['raw.github_reviews.id'],
    'change_id': ['raw.github_reviews.pull_id', 'entities._row_id'],
    'reviewer': ['raw.github_reviews.author'],
    'state': ['raw.github_reviews.state']
  } as _fields,
  -- A reviewer whose account was deleted has no login.
  concat(changes.name, ' review by ', coalesce(review.author, 'a deleted user')) as name,
  iso_utc(cast(review.submitted_at as timestamptz)) as created_at,
  cast(review.id as varchar) as source_id,
  changes._row_id as change_id,
  review.author as reviewer,
  review.state
from latest as review
inner join entities as changes
  on changes.type = 'change' and changes._row_id = stable_id('github', review.pull_id)
where review.submitted_at is not null
order by _row_id
