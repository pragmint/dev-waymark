"""The client template's jobs (templates/client-app/jobs/), built on top of the shared jobs, and
Kafka's copies of them."""

import filecmp
import json
from datetime import datetime
from pathlib import Path

import pytest

import snapshot as snapshots
from runner import CLIENTS_DIR, JOBS_DIR, build_order, connect, load_jobs, run_jobs
from snapshot import Snapshot
from test_runner import CLIENT, RUN, TYPED_PULLS, write_raw
from verify import verify_job

TEMPLATE_JOBS = Path(__file__).parent.parent / "templates" / "client-app" / "jobs"
KAFKA_JOBS = CLIENTS_DIR / "apache-kafka" / "jobs"
# Kafka has no sprints, and its Jira's agile API needs a login, so it runs every other one.
SPRINT_JOBS = {"sprints", "ticket_sprint_links", "ticket_sprint_count"}

CREATED = "2026-01-01T00:00:00.000+0000"


def day(n: int, hour: int = 0) -> str:
    return f"2026-01-{n:02d}T{hour:02d}:00:00.000+0000"


def move(history_id: str, when: str, from_id: str, from_name: str, to_id: str, to_name: str):
    item = {"field": "status", "from": from_id, "fromString": from_name,
            "to": to_id, "toString": to_name}  # fmt: skip
    return {"id": history_id, "created": when, "author": "Dev", "items": [item]}


OPEN, DOING, DONE, REOPENED = ("1", "Open"), ("3", "In Progress"), ("5", "Resolved"), ("4", "Reopened")


def issue(dlt_id, load_id, issue_id, key, status, updated, histories, complete=True, resolved=None):
    fields = {
        "summary": f"{key} summary",
        "issuetype": {"name": "Bug"},
        "status": {"name": status, "statusCategory": {"name": "To Do"}},
        "created": CREATED,
        "updated": updated,
        "resolutiondate": resolved,
    }
    changelog = {"complete": complete, "histories": histories}
    return {"id": issue_id, "key": key, "fields": json.dumps(fields),
            "changelog": json.dumps(changelog), "_dlt_id": dlt_id, "_dlt_load_id": load_id}  # fmt: skip


ISSUES = [
    # An older version of KAFKA-1, before it was resolved: only the latest version counts.
    issue("j1-old", "1", "101", "KAFKA-1", "In Progress", day(2),
          [move("11", day(2), *OPEN, *DOING)]),  # fmt: skip
    issue("j1", "2", "101", "KAFKA-1", "Resolved", day(4), [
        move("11", day(2), *OPEN, *DOING),
        move("12", day(4), *DOING, *DONE),
    ], resolved=day(4)),  # fmt: skip
    # Resolved, reopened, and back in progress: started, but not finished.
    issue("j2", "1", "102", "KAFKA-2", "In Progress", day(6), [
        move("21", day(2), *OPEN, *DOING),
        move("22", day(3), *DOING, *DONE),
        move("23", day(5), *DONE, *REOPENED),
        move("24", day(6), *REOPENED, *DOING),
    ]),  # fmt: skip
    # Jira Cloud cut its history short, so it has no status changes at all.
    issue("j3", "1", "103", "KAFKA-3", "In Progress", day(2),
          [move("31", day(2), *OPEN, *DOING)], complete=False),  # fmt: skip
    # Started, then sent back to to-do.
    issue("j4", "1", "104", "KAFKA-4", "Open", day(4), [
        move("41", day(3), *OPEN, *DOING),
        move("42", day(4), *DOING, *OPEN),
    ]),  # fmt: skip
]


def status(dlt_id, status_id, name, key, category):
    return {"id": status_id, "name": name, "category_key": key, "category_name": category,
            "_dlt_id": dlt_id, "_dlt_load_id": "1"}  # fmt: skip


STATUSES = [
    status("s1", "1", "Open", "new", "To Do"),
    status("s3", "3", "In Progress", "indeterminate", "In Progress"),
    status("s4", "4", "Reopened", "new", "To Do"),
    status("s5", "5", "Resolved", "done", "Done"),
]


def review(dlt_id, load_id, review_id, pull_id, state, author, when):
    return {"id": review_id, "pull_id": pull_id, "pull_number": pull_id, "repo": "apache/kafka",
            "state": state, "author": author, "submitted_at": datetime.fromisoformat(when),
            "_dlt_id": dlt_id, "_dlt_load_id": load_id}  # fmt: skip


REVIEWS = [
    review("r1", "1", 1, 10, "COMMENTED", "alice", "2026-01-02T12:00:00+00:00"),
    review("r2", "1", 2, 10, "APPROVED", "bob", "2026-01-03T00:00:00+00:00"),
    review("r3-old", "1", 3, 10, "APPROVED", "carol", "2026-01-03T06:00:00+00:00"),
    review("r3", "2", 3, 10, "DISMISSED", "carol", "2026-01-03T06:00:00+00:00"),
    review("r4", "1", 4, 12, "CHANGES_REQUESTED", None, "2026-01-07T00:00:00+00:00"),
    review("r5", "1", 5, 99, "APPROVED", "alice", "2026-01-07T00:00:00+00:00"),  # no such pull
]


def sprint(dlt_id, load_id, sprint_id, name, state, start=None, end=None, completed=None):
    return {"id": sprint_id, "name": name, "state": state, "goal": None, "origin_board_id": 7,
            "created_at": None, "start_at": start, "end_at": end, "completed_at": completed,
            "_dlt_id": dlt_id, "_dlt_load_id": load_id}  # fmt: skip


SPRINTS = [
    sprint("sp1-old", "1", 1, "Sprint 1", "active", "2026-01-01T00:00:00.000Z", "2026-01-15T00:00:00.000Z"),
    sprint("sp1", "2", 1, "Sprint 1", "closed", "2026-01-01T00:00:00.000Z", "2026-01-15T00:00:00.000Z",
           "2026-01-05T00:00:00.000Z"),
    sprint("sp2", "2", 2, "Sprint 2", "active", "2026-01-05T00:00:00.000Z", "2026-01-19T00:00:00.000Z"),
    sprint("sp3", "2", 3, "Sprint 3", "future"),  # no date yet, so no entity
]  # fmt: skip


def member(dlt_id, load_id, sprint_id, issue_id):
    return {"sprint_id": sprint_id, "issue_id": issue_id, "issue_key": f"K-{issue_id}",
            "_dlt_id": dlt_id, "_dlt_load_id": load_id}  # fmt: skip


SPRINT_ISSUES = [
    member("m1-old", "1", 1, "101"),
    member("m2-old", "1", 1, "102"),
    member("m4-old", "1", 1, "104"),  # taken out of Sprint 1 before its latest fetch
    member("m1", "2", 1, "101"),
    member("m2", "2", 1, "102"),
    member("m3", "2", 2, "102"),
    member("m9", "2", 2, "999"),  # an issue outside the client's JQL
]

RAW = {
    "jira_issues": ISSUES,
    "jira_statuses": STATUSES,
    "github_pulls": TYPED_PULLS,
    "github_reviews": REVIEWS,
    "jira_sprints": SPRINTS,
    "jira_sprint_issues": SPRINT_ISSUES,
}


@pytest.fixture
def snap(tmp_path: Path) -> Snapshot:
    for table, rows in RAW.items():
        write_raw(tmp_path, table, rows)
    return snapshots.start(str(tmp_path), [RUN], "s1", {})


@pytest.fixture
def jobs():
    return build_order(load_jobs([JOBS_DIR, TEMPLATE_JOBS]))


@pytest.fixture
def built(snap: Snapshot, jobs):
    assert set(run_jobs(jobs, CLIENT, snap).values()) == {"built"}
    con = connect(CLIENT)
    for table in ("entities", "entity_metadata"):
        con.execute(f"CREATE VIEW {table} AS SELECT * FROM {snap.source(table)}")
    return con


def names(built, entity_type: str) -> list[str]:
    rows = built.execute(
        "SELECT name FROM entities WHERE type = ? ORDER BY name", [entity_type]
    ).fetchall()
    return [name for (name,) in rows]


def metadata(built, entity_type: str, name: str) -> dict[str, str]:
    return dict(built.execute(
        "SELECT m.key, m.value FROM entity_metadata AS m JOIN entities AS e ON e.id = m.entity_id"
        " WHERE e.type = ? AND e.name = ?",
        [entity_type, name],
    ).fetchall())  # fmt: skip


def test_every_template_job_passes_verification(snap: Snapshot, jobs):
    assert set(run_jobs(jobs, CLIENT, snap).values()) == {"built"}
    for job in jobs:
        _, found = verify_job(job, CLIENT, snap, per_branch=1)
        assert [f for f in found if f.level == "error"] == [], job.name


def test_kafka_runs_the_templates_jobs_except_sprints():
    template = {p.name for p in TEMPLATE_JOBS.iterdir() if (p / "job.toml").exists()}
    kafka = {p.name for p in KAFKA_JOBS.iterdir() if (p / "job.toml").exists()}
    assert kafka == template - SPRINT_JOBS
    for name in kafka:
        _, mismatch, errors = filecmp.cmpfiles(
            TEMPLATE_JOBS / name, KAFKA_JOBS / name, ["job.toml", "query.sql"], shallow=False
        )
        assert mismatch == errors == [], name


def test_status_changes_come_from_complete_histories_of_the_latest_issues(built):
    assert names(built, "ticket_status_change") == [
        "KAFKA-1: In Progress → Resolved",
        "KAFKA-1: Open → In Progress",
        "KAFKA-2: In Progress → Resolved",
        "KAFKA-2: Open → In Progress",
        "KAFKA-2: Reopened → In Progress",
        "KAFKA-2: Resolved → Reopened",
        "KAFKA-4: In Progress → Open",
        "KAFKA-4: Open → In Progress",
    ]


def test_a_status_change_knows_its_groups_categories_and_time_in_status(built):
    found = metadata(built, "ticket_status_change", "KAFKA-1: In Progress → Resolved")
    assert found["ticket_key"] == "KAFKA-1"
    assert found["from_status_group"] == "Doing"  # the client's mapping
    assert found["to_status_group"] == "Done"  # Jira's category
    assert (found["from_category_key"], found["to_category_key"]) == ("indeterminate", "done")
    assert float(found["hours_in_from_status"]) == 48
    # The first move counts from the issue's creation.
    first = metadata(built, "ticket_status_change", "KAFKA-1: Open → In Progress")
    assert float(first["hours_in_from_status"]) == 24


def test_cycle_time_runs_from_first_start_to_the_finish_that_stuck(built):
    done = metadata(built, "ticket", "KAFKA-1")
    assert float(done["cycle_time_hours"]) == 48
    assert done["started_at"] == "2026-01-02T00:00:00Z"
    assert done["finished_at"] == "2026-01-04T00:00:00Z"
    reopened = metadata(built, "ticket", "KAFKA-2")
    assert "finished_at" not in reopened and "cycle_time_hours" not in reopened
    assert reopened["reopened_count"] == "1"
    sent_back = metadata(built, "ticket", "KAFKA-4")
    assert sent_back["returned_to_todo_count"] == "1"
    assert "cycle_time_hours" not in metadata(built, "ticket", "KAFKA-3")


def test_reviews_keep_their_latest_state_and_need_a_known_pull_request(built):
    assert names(built, "change_review") == [
        "apache/kafka#10 review by alice",
        "apache/kafka#10 review by bob",
        "apache/kafka#10 review by carol",
        "apache/kafka#12 review by a deleted user",
    ]
    assert metadata(built, "change_review", "apache/kafka#10 review by carol")["state"] == "DISMISSED"


def test_review_activity_is_added_to_each_reviewed_change(built):
    found = metadata(built, "change", "apache/kafka#10")
    assert (found["review_count"], found["reviewer_count"]) == ("3", "3")
    assert found["first_review_at"] == "2026-01-02T12:00:00Z"
    assert found["first_approved_at"] == "2026-01-03T00:00:00Z"
    assert float(found["hours_to_first_review"]) == 12
    assert metadata(built, "change", "apache/kafka#12")["changes_requested_count"] == "1"
    assert "review_count" not in metadata(built, "change", "apache/kafka#11")


def test_sprints_keep_their_latest_state_and_need_a_date(built):
    assert names(built, "sprint") == ["Sprint 1", "Sprint 2"]
    found = metadata(built, "sprint", "Sprint 1")
    assert found["state"] == "closed"
    assert found["completed_at"] == "2026-01-05T00:00:00Z"


def test_a_sprints_tickets_are_the_ones_in_its_latest_fetch(built):
    assert names(built, "ticket_sprint_link") == [
        "KAFKA-1 in Sprint 1",
        "KAFKA-2 in Sprint 1",
        "KAFKA-2 in Sprint 2",
    ]
    assert metadata(built, "ticket_sprint_link", "KAFKA-1 in Sprint 1")["done_in_sprint"] == "true"
    assert metadata(built, "ticket_sprint_link", "KAFKA-2 in Sprint 2")["done_in_sprint"] == "false"
    assert metadata(built, "ticket", "KAFKA-2")["sprint_count"] == "2"
    assert "sprint_count" not in metadata(built, "ticket", "KAFKA-4")
