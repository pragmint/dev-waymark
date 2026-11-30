"""GitHub pull requests into raw.github_pulls and their reviews into raw.github_reviews, one dlt
resource of each per repo in the client's `[github]`.

A source module: the pipeline's extract.py runs every module in sources/, in name order, and
gives each the client config, the environment, and where an incremental run fetches from. It
handles the rest: the lock, the run record, and where and how the files are written. This copy is
the client's to change, but the shared jobs read raw.github_pulls, so keep the columns they read.
"""

from datetime import UTC, datetime, timedelta
from typing import Any, Callable, Iterator, Mapping

import dlt
from dlt.common.schema import Schema
from dlt.sources import DltSource
from dlt.sources.helpers import requests
from dlt.sources.rest_api import rest_api_resources

PAGE_SIZE = 100
# GitHub's `updated_at` is UTC to the second, so the overlap only covers clock skew. Records
# fetched twice are harmless: the jobs keep the latest version of each.
OVERLAP = timedelta(hours=1)

# dlt drops a column that is all null in a load, so a run could lose a field depending on what
# it fetched. Declaring what the jobs read keeps the raw schema the same on every run.
PULL_COLUMNS = {
    "title": {"data_type": "text"},
    "body": {"data_type": "text"},
    "created_at": {"data_type": "timestamp"},
    "updated_at": {"data_type": "timestamp"},
    "closed_at": {"data_type": "timestamp"},
    "merged_at": {"data_type": "timestamp"},
}
REVIEW_COLUMNS = {
    "id": {"data_type": "bigint"},
    "pull_id": {"data_type": "bigint"},
    "pull_number": {"data_type": "bigint"},
    "repo": {"data_type": "text"},
    "state": {"data_type": "text"},
    "author": {"data_type": "text"},
    "submitted_at": {"data_type": "timestamp"},
}
# Pull requests per GraphQL page, and reviews fetched with each; one with more is fetched whole
# from the REST API. One GraphQL request instead of one REST request per pull request is what
# makes a full run of a large repo fit GitHub's rate limit.
REVIEW_PAGE_SIZE = 50
REVIEWS_PER_PULL = 100
REVIEWS_QUERY = """
query($owner: String!, $name: String!, $after: String, $field: IssueOrderField!,
      $direction: OrderDirection!, $pulls: Int!, $reviews: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: $pulls, after: $after, orderBy: {field: $field, direction: $direction}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        databaseId
        number
        updatedAt
        reviews(first: $reviews) {
          totalCount
          nodes { databaseId state submittedAt author { login } }
        }
      }
    }
  }
}
"""

Post = Callable[[dict[str, Any]], dict[str, Any]]
GetReviews = Callable[[str, int], list[dict[str, Any]]]


def since(cursor: datetime) -> str:
    """Where an incremental run fetches from, given when the last run started."""
    return (cursor - OVERLAP).astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def slim_pull(pull: dict[str, Any]) -> dict[str, Any]:
    """Drop the full repo objects GitHub nests in each PR, keeping the branch and repo names."""

    def slim_ref(ref: dict[str, Any]) -> dict[str, Any]:
        repo = ref.get("repo") or {}
        return {"ref": ref.get("ref"), "sha": ref.get("sha"), "repo": repo.get("full_name")}

    return {**pull, "head": slim_ref(pull["head"]), "base": slim_ref(pull["base"])}


def pulls_endpoint(repo: str, since: str | None) -> dict[str, Any]:
    """A full run pages by creation date, which doesn't move under it. GitHub's pull list has no
    `since` filter, so an incremental run pages newest-updated first and stops at the cursor."""
    params = {"state": "all", "per_page": PAGE_SIZE}
    if since is None:
        params = {**params, "sort": "created", "direction": "asc"}
        return {"path": f"repos/{repo}/pulls", "params": params}
    return {
        "path": f"repos/{repo}/pulls",
        "params": {**params, "sort": "updated", "direction": "desc"},
        "incremental": {"cursor_path": "updated_at", "initial_value": since, "row_order": "desc"},
    }


def review_row(repo: str, pull: dict[str, Any], review: dict[str, Any]) -> dict[str, Any]:
    author = review.get("author") or {}
    return {
        "id": review["databaseId"],
        "pull_id": pull["databaseId"],
        "pull_number": pull["number"],
        "repo": repo,
        "state": review["state"],
        "author": author.get("login"),
        "submitted_at": review["submittedAt"],
    }


def rest_review(review: dict[str, Any]) -> dict[str, Any]:
    """A REST review in the shape GraphQL returns it: the ids are the same."""
    return {
        "databaseId": review["id"],
        "state": review["state"],
        "submittedAt": review.get("submitted_at"),
        "author": {"login": (review.get("user") or {}).get("login")},
    }


def review_pages(
    repo: str, since: str | None, post: Post, get_reviews: GetReviews
) -> Iterator[list[dict[str, Any]]]:
    """Each page of pull requests' submitted reviews. A full run pages by creation date; an
    incremental one newest-updated first, stopping at the cursor, as the pulls resource does. A
    review updates its pull request, so a run fetches the reviews of every pull it fetches."""
    owner, name = repo.split("/", 1)
    variables: dict[str, Any] = {
        "owner": owner,
        "name": name,
        "after": None,
        "field": "CREATED_AT" if since is None else "UPDATED_AT",
        "direction": "ASC" if since is None else "DESC",
        "pulls": REVIEW_PAGE_SIZE,
        "reviews": REVIEWS_PER_PULL,
    }
    while True:
        body = post({"query": REVIEWS_QUERY, "variables": variables})
        if body.get("errors"):
            raise RuntimeError(f"GitHub GraphQL error for {repo}: {body['errors']}")
        pulls = body["data"]["repository"]["pullRequests"]
        rows, done = [], False
        for pull in pulls["nodes"]:
            if since is not None and pull["updatedAt"] < since:
                done = True
                break
            reviews = pull["reviews"]
            nodes = reviews["nodes"]
            if reviews["totalCount"] > len(nodes):
                nodes = [rest_review(r) for r in get_reviews(repo, pull["number"])]
            # A pending review is a draft only its author sees; it has no submitted time.
            rows += [review_row(repo, pull, r) for r in nodes if r.get("submittedAt")]
        if rows:
            yield rows
        if done or not pulls["pageInfo"]["hasNextPage"]:
            return
        variables = {**variables, "after": pulls["pageInfo"]["endCursor"]}


def github_api(token: str) -> tuple[Post, GetReviews]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}

    def post(payload: dict[str, Any]) -> dict[str, Any]:
        response = requests.post("https://api.github.com/graphql", json=payload, headers=headers)
        response.raise_for_status()
        return response.json()

    def get_reviews(repo: str, number: int) -> list[dict[str, Any]]:
        reviews, page = [], 1
        while True:
            response = requests.get(
                f"https://api.github.com/repos/{repo}/pulls/{number}/reviews",
                params={"per_page": PAGE_SIZE, "page": page},
                headers=headers,
            )
            response.raise_for_status()
            found = response.json()
            reviews += found
            if len(found) < PAGE_SIZE:
                return reviews
            page += 1

    return post, get_reviews


def review_resources(repos: list[str], env: Mapping[str, str], since: str | None) -> list[Any]:
    post, get_reviews = github_api(token(env))
    return [
        dlt.resource(
            review_pages(repo, since, post, get_reviews),
            name=f"github_reviews_{slug(repo)}",
            table_name="github_reviews",
            primary_key="id",
            columns=REVIEW_COLUMNS,
        )
        for repo in repos
    ]


def token(env: Mapping[str, str]) -> str:
    found = env.get("GITHUB_TOKEN")
    if not found:
        raise ValueError("GITHUB_TOKEN is required")
    return found


def slug(repo: str) -> str:
    return repo.replace("/", "_").replace("-", "_")


def config(repos: list[str], env: Mapping[str, str], since: str | None = None) -> dict[str, Any]:
    return {
        "client": {
            "base_url": "https://api.github.com/",
            "auth": {"type": "bearer", "token": token(env)},
            "paginator": {"type": "header_link"},
        },
        "resources": [
            {
                "name": f"github_pulls_{slug(repo)}",
                "table_name": "github_pulls",
                "primary_key": "id",
                "columns": PULL_COLUMNS,
                "processing_steps": [{"map": slim_pull}],
                "endpoint": pulls_endpoint(repo, since),
            }
            for repo in repos
        ],
    }


def source(client: Mapping[str, Any], env: Mapping[str, str], since: str | None) -> DltSource:
    """The dlt source for one run: everything when `since` is None, else what changed since."""
    repos = client["github"]["repos"]
    resources = [*rest_api_resources(config(repos, env, since)), *review_resources(repos, env, since)]
    found = DltSource(Schema("github"), "github", resources)
    # Nesting 0 keeps nested objects as JSON columns; the jobs pick what they need.
    found.max_table_nesting = 0
    return found
