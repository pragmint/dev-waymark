"""Jira issues into raw.jira_issues, from the JQL in the client's `[jira]`, with each issue's
status history; Jira's statuses into raw.jira_statuses; and, for the boards in `sprint_boards`,
their sprints into raw.jira_sprints and each sprint's issues into raw.jira_sprint_issues.

A source module: the pipeline's extract.py runs every module in sources/, in name order, and
gives each the client config, the environment, and where an incremental run fetches from. It
handles the rest: the lock, the run record, and where and how the files are written. This copy is
the client's to change, but the shared jobs read raw.jira_issues, so keep the columns they read.
"""

import re
from datetime import UTC, datetime, timedelta
from typing import Any, Mapping

from dlt.sources import DltSource
from dlt.sources.rest_api import rest_api_source

PAGE_SIZE = 100
# JQL dates are in the Jira user's time zone (anywhere from -12 to +14 hours) and to the minute,
# so a day of overlap covers any of them. Records fetched twice are harmless: the jobs keep the
# latest version of each.
OVERLAP = timedelta(days=1)
ORDER_BY = re.compile(r"(?:^|\s+)order\s+by\s+", re.IGNORECASE)
# The changelog fields kept from each issue's history. The rest (descriptions, comments) is most
# of a changelog's size and no job reads it.
HISTORY_FIELDS = {"status"}
AGILE_PAGE_SIZE = 50

# dlt drops a column that is all null in a load, so a run could lose a field depending on what
# it fetched. Declaring what the jobs read keeps the raw schema the same on every run.
ISSUE_COLUMNS = {"changelog": {"data_type": "json"}}
STATUS_COLUMNS = {
    "id": {"data_type": "text"},
    "name": {"data_type": "text"},
    "category_key": {"data_type": "text"},
    "category_name": {"data_type": "text"},
}
SPRINT_COLUMNS = {
    "id": {"data_type": "bigint"},
    "name": {"data_type": "text"},
    "state": {"data_type": "text"},
    "goal": {"data_type": "text"},
    "origin_board_id": {"data_type": "bigint"},
    "created_at": {"data_type": "text"},
    "start_at": {"data_type": "text"},
    "end_at": {"data_type": "text"},
    "completed_at": {"data_type": "text"},
}
SPRINT_ISSUE_COLUMNS = {
    "sprint_id": {"data_type": "bigint"},
    "issue_id": {"data_type": "text"},
    "issue_key": {"data_type": "text"},
}


def since(cursor: datetime) -> str:
    """Where an incremental run fetches from, given when the last run started."""
    return (cursor - OVERLAP).astimezone(UTC).strftime("%Y-%m-%d %H:%M")


def auth(flavor: str, env: Mapping[str, str]) -> dict[str, str] | None:
    token = env.get("JIRA_API_TOKEN")
    if flavor == "cloud":
        email = env.get("JIRA_EMAIL")
        if not (email and token):
            raise ValueError("JIRA_EMAIL and JIRA_API_TOKEN are required for Jira Cloud")
        return {"type": "http_basic", "username": email, "password": token}
    return {"type": "bearer", "token": token} if token else None


def incremental_jql(jql: str, since: str | None) -> str:
    """The client's JQL, narrowed to issues updated since the cursor, keeping its ORDER BY."""
    if since is None:
        return jql
    parts = ORDER_BY.split(jql, maxsplit=1)
    where = parts[0].strip()
    order = f" ORDER BY {parts[1].strip()}" if len(parts) > 1 else ""
    clause = f'updated >= "{since}"'
    return f"({where}) AND {clause}{order}" if where else f"{clause}{order}"


def slim_changelog(issue: dict[str, Any]) -> dict[str, Any]:
    """Keep only the status changes of an issue's history, and whether the history is all there:
    Jira Cloud's search returns at most the 40 most recent histories of each issue."""
    changelog = issue.get("changelog") or {}
    histories = changelog.get("histories") or []
    kept = []
    for history in histories:
        items = [
            {k: item.get(k) for k in ("field", "from", "fromString", "to", "toString")}
            for item in history.get("items") or []
            if item.get("field") in HISTORY_FIELDS
        ]
        if items:
            author = (history.get("author") or {}).get("displayName")
            kept.append(
                {"id": history["id"], "created": history["created"], "author": author, "items": items}
            )
    complete = changelog.get("total", len(histories)) <= len(histories)
    return {**issue, "changelog": {"complete": complete, "histories": kept}}


def slim_status(status: dict[str, Any]) -> dict[str, Any]:
    category = status.get("statusCategory") or {}
    return {
        "id": str(status["id"]),
        "name": status.get("name"),
        "category_key": category.get("key"),
        "category_name": category.get("name"),
    }


def slim_sprint(sprint: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": sprint["id"],
        "name": sprint.get("name"),
        "state": sprint.get("state"),
        "goal": sprint.get("goal") or None,
        "origin_board_id": sprint.get("originBoardId"),
        "created_at": sprint.get("createdDate"),
        "start_at": sprint.get("startDate"),
        "end_at": sprint.get("endDate"),
        "completed_at": sprint.get("completeDate"),
    }


def sprint_issue(parent: str):
    """A sprint's issue, named with the sprint it was fetched for. dlt names the parent's id after
    the parent resource, which differs per board, so it's renamed to one column."""

    def slim(issue: dict[str, Any]) -> dict[str, Any]:
        return {
            "sprint_id": issue[f"_{parent}_id"],
            "issue_id": str(issue["id"]),
            "issue_key": issue.get("key"),
        }

    return slim


def endpoint(flavor: str, jql: str) -> dict[str, Any]:
    params = {"jql": jql, "fields": "*all", "expand": "changelog"}
    if flavor == "cloud":
        return {
            "path": "rest/api/3/search/jql",
            "params": {**params, "maxResults": PAGE_SIZE},
            "data_selector": "issues",
            "paginator": {
                "type": "cursor",
                "cursor_path": "nextPageToken",
                "cursor_param": "nextPageToken",
            },
        }
    if flavor == "server":
        return {
            "path": "rest/api/2/search",
            "params": params,
            "data_selector": "issues",
            "paginator": {
                "type": "offset",
                "limit": PAGE_SIZE,
                "offset_param": "startAt",
                "limit_param": "maxResults",
                "total_path": "total",
            },
        }
    raise ValueError(f"Unknown Jira flavor: {flavor!r}")


def statuses(flavor: str) -> dict[str, Any]:
    """Every status, with its category: a changelog names statuses but not their categories."""
    version = 3 if flavor == "cloud" else 2
    return {
        "name": "jira_statuses",
        "primary_key": "id",
        "columns": STATUS_COLUMNS,
        "processing_steps": [{"map": slim_status}],
        "endpoint": {"path": f"rest/api/{version}/status", "paginator": "single_page"},
    }


def agile_paginator(total: bool) -> dict[str, Any]:
    paginator: dict[str, Any] = {
        "type": "offset",
        "limit": AGILE_PAGE_SIZE,
        "offset_param": "startAt",
        "limit_param": "maxResults",
    }
    # A board's sprint list has no total, only isLast; an empty page ends it.
    return {**paginator, "total_path": "total"} if total else {**paginator, "total_path": None}


def sprints(board: int) -> list[dict[str, Any]]:
    """A board's sprints, and each sprint's issues. Both are fetched whole on every run: the
    agile API can't filter on what changed, and an issue leaving a sprint only shows as its
    absence from the sprint's latest fetch."""
    parent = f"jira_sprints_b{board}"
    return [
        {
            "name": parent,
            "table_name": "jira_sprints",
            "primary_key": "id",
            "columns": SPRINT_COLUMNS,
            "processing_steps": [{"map": slim_sprint}],
            "endpoint": {
                "path": f"rest/agile/1.0/board/{board}/sprint",
                "data_selector": "values",
                "paginator": agile_paginator(total=False),
            },
        },
        {
            "name": f"jira_sprint_issues_b{board}",
            "table_name": "jira_sprint_issues",
            "columns": SPRINT_ISSUE_COLUMNS,
            "include_from_parent": ["id"],
            "processing_steps": [{"map": sprint_issue(parent)}],
            "endpoint": {
                "path": "rest/agile/1.0/sprint/{sprint_id}/issue",
                "params": {
                    "sprint_id": {"type": "resolve", "resource": parent, "field": "id"},
                    "fields": "created",
                },
                "data_selector": "issues",
                "paginator": agile_paginator(total=True),
            },
        },
    ]


def config(
    jira: Mapping[str, Any], env: Mapping[str, str], since: str | None = None
) -> dict[str, Any]:
    flavor = jira["flavor"]
    client: dict[str, Any] = {"base_url": jira["base_url"].rstrip("/") + "/"}
    found = auth(flavor, env)
    if found:
        client["auth"] = found
    return {
        "client": client,
        "resources": [
            {
                "name": "jira_issues",
                "primary_key": "id",
                "columns": ISSUE_COLUMNS,
                "processing_steps": [{"map": slim_changelog}],
                "endpoint": endpoint(flavor, incremental_jql(jira["jql"], since)),
            },
            statuses(flavor),
            *[r for board in jira.get("sprint_boards", []) for r in sprints(int(board))],
        ],
    }


def source(client: Mapping[str, Any], env: Mapping[str, str], since: str | None) -> DltSource:
    """The dlt source for one run: everything when `since` is None, else what changed since."""
    # Nesting 0 keeps nested objects as JSON columns. Custom fields differ per client and would
    # otherwise become hundreds of columns; the jobs pick what they need.
    return rest_api_source(config(client["jira"], env, since), name="jira", max_table_nesting=0)
