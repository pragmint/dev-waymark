"""The client template's source modules (templates/client-app/sources/), and how they're loaded."""

import importlib.util
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType

import pytest

from extract import DEFAULT_SOURCES, load_sources

SOURCES = {found.name: found for found in load_sources(DEFAULT_SOURCES)}
SERVER = {"flavor": "server", "base_url": "https://jira.example.org/jira/", "jql": "project = A"}
CLOUD = {"flavor": "cloud", "base_url": "https://acme.atlassian.net", "jql": "project = A"}
NOW = datetime(2026, 11, 11, 12, 0, 0, tzinfo=UTC)
ENV = {"GITHUB_TOKEN": "t"}


def module(name: str) -> ModuleType:
    """A source module itself, for its helpers."""
    path = DEFAULT_SOURCES / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_source_{name}", path)
    assert spec and spec.loader
    found = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(found)
    return found


github = module("github")
jira = module("jira")


def test_the_template_fetches_github_then_jira():
    assert list(SOURCES) == ["github", "jira"]


def test_modules_starting_with_an_underscore_are_skipped(tmp_path: Path):
    (tmp_path / "_helpers.py").write_text("X = 1\n")
    (tmp_path / "linear.py").write_text("def since(c): return 's'\ndef source(c, e, s): return s\n")
    assert [found.name for found in load_sources(tmp_path)] == ["linear"]


def test_a_module_without_since_and_source_is_rejected(tmp_path: Path):
    (tmp_path / "linear.py").write_text("def source(c, e, s): return s\n")
    with pytest.raises(ValueError, match="doesn't define since"):
        load_sources(tmp_path)


def test_a_folder_without_sources_is_rejected(tmp_path: Path):
    with pytest.raises(ValueError, match="No source modules"):
        load_sources(tmp_path)


def test_slim_pull_keeps_branch_and_repo_names_only():
    ref = {"ref": "KAFKA-1-fix", "sha": "abc", "repo": {"full_name": "a/b", "big": "x"}}
    slim = github.slim_pull({"id": 1, "title": "KAFKA-1: fix", "head": ref, "base": ref})
    assert slim["title"] == "KAFKA-1: fix"
    assert slim["head"] == {"ref": "KAFKA-1-fix", "sha": "abc", "repo": "a/b"}


def test_slim_pull_handles_a_deleted_fork():
    slim = github.slim_pull({"id": 1, "head": {"ref": "x", "sha": "a", "repo": None}, "base": {}})
    assert slim["head"]["repo"] is None


def test_github_requires_a_token():
    with pytest.raises(ValueError, match="GITHUB_TOKEN"):
        github.config(["a/b"], {})


def test_github_repos_share_one_table_under_distinct_resources():
    resources = github.config(["a/b-c", "d/e"], ENV)["resources"]
    assert [r["name"] for r in resources] == ["github_pulls_a_b_c", "github_pulls_d_e"]
    assert {r["table_name"] for r in resources} == {"github_pulls"}


def test_a_full_github_run_pages_by_creation_date():
    endpoint = github.config(["a/b"], ENV)["resources"][0]["endpoint"]
    assert endpoint["params"]["sort"] == "created"
    assert "incremental" not in endpoint


def test_an_incremental_github_run_pages_newest_updated_first_and_stops_at_the_cursor():
    endpoint = github.config(["a/b"], ENV, "2026-11-10T11:00:00Z")["resources"][0]["endpoint"]
    assert endpoint["params"] | {"sort": "updated", "direction": "desc"} == endpoint["params"]
    assert endpoint["incremental"] == {
        "cursor_path": "updated_at",
        "initial_value": "2026-11-10T11:00:00Z",
        "row_order": "desc",
    }


def test_cursors_reach_back_past_the_last_run_start():
    assert SOURCES["github"].since(NOW) == "2026-11-11T11:00:00Z"
    assert SOURCES["jira"].since(NOW) == "2026-11-10 12:00"


def test_server_jira_is_anonymous_without_a_token():
    assert "auth" not in jira.config(SERVER, {})["client"]


def test_server_jira_uses_v2_offset_paging():
    endpoint = jira.config(SERVER, {})["resources"][0]["endpoint"]
    assert endpoint["path"] == "rest/api/2/search"
    assert endpoint["paginator"]["offset_param"] == "startAt"


def test_cloud_jira_uses_v3_cursor_paging():
    env = {"JIRA_EMAIL": "e", "JIRA_API_TOKEN": "t"}
    endpoint = jira.config(CLOUD, env)["resources"][0]["endpoint"]
    assert endpoint["path"] == "rest/api/3/search/jql"
    assert endpoint["paginator"]["cursor_param"] == "nextPageToken"


def test_cloud_jira_requires_email_and_token():
    with pytest.raises(ValueError, match="JIRA_EMAIL"):
        jira.auth("cloud", {"JIRA_API_TOKEN": "t"})


def test_unknown_jira_flavor_is_rejected():
    with pytest.raises(ValueError, match="flavor"):
        jira.config({**SERVER, "flavor": "other"}, {})


@pytest.mark.parametrize(
    ("jql", "expected"),
    [
        ("project = A ORDER BY key ASC", '(project = A) AND updated >= "S" ORDER BY key ASC'),
        ("project = A or project = B", '(project = A or project = B) AND updated >= "S"'),
        ("order by key", 'updated >= "S" ORDER BY key'),
        ("", 'updated >= "S"'),
    ],
)
def test_incremental_jql_narrows_the_clients_query_and_keeps_its_order(jql, expected):
    assert jira.incremental_jql(jql, "S") == expected
    assert jira.incremental_jql(jql, None) == jql


def test_an_incremental_jira_run_filters_on_updated():
    params = jira.config(SERVER, {}, "2026-11-10 12:00")["resources"][0]["endpoint"]["params"]
    assert params["jql"] == '(project = A) AND updated >= "2026-11-10 12:00"'


def test_each_source_names_its_dlt_source_after_itself():
    client = {"client": "acme", "github": {"repos": ["a/b"]}, "jira": SERVER}
    assert SOURCES["github"].source(client, ENV, None).name == "github"
    assert SOURCES["jira"].source(client, {}, None).name == "jira"


def test_jira_fetches_issues_with_their_history_and_every_status():
    resources = jira.config(SERVER, {})["resources"]
    assert [r["name"] for r in resources] == ["jira_issues", "jira_statuses"]
    assert resources[0]["endpoint"]["params"]["expand"] == "changelog"
    assert resources[1]["endpoint"]["path"] == "rest/api/2/status"
    assert jira.config(CLOUD, {"JIRA_EMAIL": "e", "JIRA_API_TOKEN": "t"})["resources"][1][
        "endpoint"
    ]["path"] == "rest/api/3/status"


def test_slim_changelog_keeps_status_moves_and_whether_the_history_is_whole():
    status = {"field": "status", "from": "1", "fromString": "Open", "to": "3",
              "toString": "In Progress", "tmpFromAccountId": None}  # fmt: skip
    issue = {"id": "1", "changelog": {"total": 3, "histories": [
        {"id": "9", "created": "c", "author": {"displayName": "Ann", "name": "ann"},
         "items": [status, {"field": "assignee"}]},
        {"id": "8", "created": "d", "items": [{"field": "description", "toString": "big"}]},
    ]}}  # fmt: skip
    slim = jira.slim_changelog(issue)["changelog"]
    assert slim["complete"] is False  # 3 histories, 2 fetched
    assert slim["histories"] == [{"id": "9", "created": "c", "author": "Ann", "items": [
        {k: status[k] for k in ("field", "from", "fromString", "to", "toString")}
    ]}]  # fmt: skip
    assert jira.slim_changelog({"id": "2"})["changelog"] == {"complete": True, "histories": []}


def test_slim_status_flattens_its_category():
    found = jira.slim_status(
        {"id": 3, "name": "In Progress", "statusCategory": {"key": "indeterminate", "name": "Doing"}}
    )
    assert found == {"id": "3", "name": "In Progress", "category_key": "indeterminate",
                     "category_name": "Doing"}  # fmt: skip


def test_each_sprint_board_adds_its_sprints_and_their_issues_to_two_tables():
    resources = jira.config({**SERVER, "sprint_boards": [7, 8]}, {})["resources"][2:]
    assert [r["name"] for r in resources] == [
        "jira_sprints_b7", "jira_sprint_issues_b7", "jira_sprints_b8", "jira_sprint_issues_b8"
    ]  # fmt: skip
    assert {r["table_name"] for r in resources} == {"jira_sprints", "jira_sprint_issues"}
    assert resources[1]["endpoint"]["params"]["sprint_id"]["resource"] == "jira_sprints_b7"
    assert jira.sprint_issue("jira_sprints_b7")({"id": 101, "key": "A-1", "_jira_sprints_b7_id": 5}) == {
        "sprint_id": 5, "issue_id": "101", "issue_key": "A-1"
    }  # fmt: skip


def pull_page(pulls, has_next=False, cursor="c1"):
    return {"data": {"repository": {"pullRequests": {
        "pageInfo": {"hasNextPage": has_next, "endCursor": cursor}, "nodes": pulls,
    }}}}  # fmt: skip


def graphql_pull(pull_id, updated, reviews, total=None):
    nodes = [{"databaseId": r, "state": "APPROVED", "submittedAt": s, "author": {"login": "a"}}
             for r, s in reviews]  # fmt: skip
    return {"databaseId": pull_id, "number": pull_id, "updatedAt": updated,
            "reviews": {"totalCount": len(nodes) if total is None else total, "nodes": nodes}}  # fmt: skip


def test_reviews_page_through_every_pull_and_skip_pending_ones():
    pages = [
        pull_page([graphql_pull(1, "2026-01-02T00:00:00Z", [(11, "t1"), (12, None)])], True),
        pull_page([graphql_pull(2, "2026-01-01T00:00:00Z", [(21, "t2")])]),
    ]
    sent = []

    def post(payload):
        sent.append(payload["variables"])
        return pages[len(sent) - 1]

    rows = [row for page in github.review_pages("a/b", None, post, lambda *_: []) for row in page]
    assert [(r["id"], r["pull_id"], r["repo"]) for r in rows] == [(11, 1, "a/b"), (21, 2, "a/b")]
    assert (sent[0]["field"], sent[0]["direction"], sent[0]["after"]) == ("CREATED_AT", "ASC", None)
    assert sent[1]["after"] == "c1"


def test_an_incremental_review_run_stops_at_the_cursor():
    page = pull_page([
        graphql_pull(1, "2026-01-03T00:00:00Z", [(11, "t1")]),
        graphql_pull(2, "2026-01-01T00:00:00Z", [(21, "t2")]),
    ], has_next=True)  # fmt: skip
    sent = []

    def post(payload):
        sent.append(payload["variables"])
        return page

    pages = list(github.review_pages("a/b", "2026-01-02T00:00:00Z", post, lambda *_: []))
    assert [[r["id"] for r in p] for p in pages] == [[11]]
    assert len(sent) == 1 and sent[0]["field"] == "UPDATED_AT"


def test_a_pull_with_more_reviews_than_a_page_gets_them_all_from_rest():
    page = pull_page([graphql_pull(1, "2026-01-02T00:00:00Z", [(11, "t1")], total=2)])
    rest = [{"id": 11, "state": "COMMENTED", "submitted_at": "t1", "user": {"login": "a"}},
            {"id": 12, "state": "APPROVED", "submitted_at": "t2", "user": None}]  # fmt: skip
    asked = []

    def get_reviews(repo, number):
        asked.append((repo, number))
        return rest

    rows = next(github.review_pages("a/b", None, lambda _: page, get_reviews))
    assert asked == [("a/b", 1)]
    assert [(r["id"], r["state"], r["author"]) for r in rows] == [
        (11, "COMMENTED", "a"), (12, "APPROVED", None)
    ]  # fmt: skip


def test_a_graphql_error_fails_the_run():
    with pytest.raises(RuntimeError, match="GraphQL"):
        next(github.review_pages("a/b", None, lambda _: {"errors": ["nope"]}, lambda *_: []))


def test_github_fetches_pulls_and_reviews_per_repo():
    client = {"client": "acme", "github": {"repos": ["a/b", "c/d"]}}
    assert list(SOURCES["github"].source(client, ENV, None).resources) == [
        "github_pulls_a_b", "github_pulls_c_d", "github_reviews_a_b", "github_reviews_c_d"
    ]  # fmt: skip
