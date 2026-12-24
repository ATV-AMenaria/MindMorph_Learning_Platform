"""Tests for Time-aware Roadmap Planning using Google OR-Tools CP-SAT."""
import os
import sys
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.append(ROOT)

os.environ["MINDMORPH_STORE"] = "memory"

import pytest

import api.routes as routes
from api.main import app
from persistence.repository import _memory_singleton
from services.learning_service import grade, new_learning_session, replan_session_schedule
from services.roadmap_scheduler import decompose_skill_graph_into_units, solve_roadmap_schedule
from services.security import create_access_token
from tests.api_client import AuthenticatedClient as TestClient


def _fractions_graph():
    return {
        "summary": "Fractions Mastery Path",
        "nodes": [
            {
                "id": "equiv_fractions",
                "label": "Equivalent Fractions",
                "description": "Recognize and build equivalent fractions",
                "level": "foundational",
            },
            {
                "id": "add_fractions",
                "label": "Adding Fractions",
                "description": "Add fractions with like and unlike denominators",
                "level": "foundational",
            },
            {
                "id": "sub_fractions",
                "label": "Subtracting Fractions",
                "description": "Subtract fractions and simplify results",
                "level": "intermediate",
            },
            {
                "id": "mixed_numbers",
                "label": "Mixed Numbers",
                "description": "Convert and compute with mixed numbers",
                "level": "advanced",
            },
        ],
        "edges": [
            {"source": "equiv_fractions", "target": "add_fractions", "relation": "prerequisite"},
            {"source": "add_fractions", "target": "sub_fractions", "relation": "prerequisite"},
            {"source": "sub_fractions", "target": "mixed_numbers", "relation": "prerequisite"},
        ],
    }


def _assert_prerequisite_order(schedule: dict, skill_graph: dict) -> None:
    """Verify every intra-node (study -> practice) and inter-node prerequisite is respected."""
    positions: dict[str, list[tuple[int, int]]] = {}
    unit_positions: dict[str, tuple[int, int]] = {}
    pos = 0
    for day in schedule["days"]:
        assert day["allocated_minutes"] <= day["capacity_minutes"]
        if day["is_missed"]:
            assert day["capacity_minutes"] == 0
            assert day["units"] == []
        for u in day["units"]:
            coord = (day["day_index"], pos)
            positions.setdefault(u["node_id"], []).append(coord)
            unit_positions[u["unit_id"]] = coord
            pos += 1

    # Inter-node prerequisite edges: all units of source finish before any unit of target starts.
    for edge in skill_graph["edges"]:
        src, tgt = edge["source"], edge["target"]
        if src in positions and tgt in positions:
            assert max(positions[src]) < min(positions[tgt]), (
                f"Prerequisite violation: {src} ({max(positions[src])}) >= {tgt} ({min(positions[tgt])})"
            )


def test_rahul_20min_vs_priya_60min_fractions_example():
    graph = _fractions_graph()
    start = "2026-12-01"

    rahul = solve_roadmap_schedule(graph, daily_minutes=20, start_date=start)
    priya = solve_roadmap_schedule(graph, daily_minutes=60, start_date=start)

    assert rahul["feasible"] is True
    assert priya["feasible"] is True
    _assert_prerequisite_order(rahul, graph)
    _assert_prerequisite_order(priya, graph)

    # Rahul (20 min/day): Day 1 holds Equivalent Fractions study + practice (20m), Adding Fractions comes later.
    rahul_day1_nodes = {u["node_id"] for u in rahul["days"][0]["units"]}
    assert rahul_day1_nodes == {"equiv_fractions"}
    assert rahul["days"][0]["allocated_minutes"] == 20

    # Priya (60 min/day): Day 1 packs multiple skills in prerequisite order with practice between them.
    priya_day1_nodes = [u["node_id"] for u in priya["days"][0]["units"]]
    assert "equiv_fractions" in priya_day1_nodes
    assert "add_fractions" in priya_day1_nodes
    assert len(priya_day1_nodes) >= 4
    assert priya["estimated_days"] < rahul["estimated_days"]


def test_large_topics_split_into_manageable_daily_units():
    graph = {
        "summary": "Deep Topic",
        "nodes": [
            {
                "id": "deep_topic",
                "label": "Advanced Distributed Systems",
                "description": "Consensus and replication",
                "level": "advanced",
                "estimated_minutes": 50,
            }
        ],
        "edges": [],
    }
    units, _ = decompose_skill_graph_into_units(graph, daily_minutes=20)
    assert len(units) >= 3
    assert all(u.duration_minutes <= 20 for u in units)

    sched = solve_roadmap_schedule(graph, daily_minutes=20, start_date="2026-12-01")
    assert sched["feasible"] is True
    assert sched["estimated_days"] >= 3
    for day in sched["days"]:
        assert day["allocated_minutes"] <= 20


def test_missed_day_shifts_remaining_units_without_breaking_prerequisites():
    graph = _fractions_graph()
    sched = solve_roadmap_schedule(
        graph, daily_minutes=30, start_date="2026-12-01", missed_days=[1]
    )
    assert sched["feasible"] is True
    _assert_prerequisite_order(sched, graph)

    day2 = sched["days"][1]
    assert day2["day_index"] == 1
    assert day2["is_missed"] is True
    assert day2["capacity_minutes"] == 0
    assert day2["units"] == []


def test_infeasible_target_date_explains_extra_time_and_recommended_minutes():
    graph = _fractions_graph()
    start = date(2026, 12, 1)
    # 2 days at 20 min/day = 40 min capacity, while graph needs ~115 min.
    tight_target = (start + timedelta(days=1)).isoformat()
    sched = solve_roadmap_schedule(
        graph,
        daily_minutes=20,
        start_date=start.isoformat(),
        target_date=tight_target,
    )
    assert sched["status"] == "infeasible_target"
    assert sched["feasible"] is False
    assert sched["extra_days_needed"] > 0
    assert sched["recommended_daily_minutes"] is not None
    assert sched["recommended_daily_minutes"] > 20
    assert "extra day" in sched["feasibility_note"].lower()
    assert f"{sched['recommended_daily_minutes']} min/day" in sched["feasibility_note"]

    # Applying the recommended daily minutes makes the exact same target_date feasible.
    fixed = solve_roadmap_schedule(
        graph,
        daily_minutes=sched["recommended_daily_minutes"],
        start_date=start.isoformat(),
        target_date=tight_target,
    )
    assert fixed["feasible"] is True
    assert fixed["status"] == "optimal"
    assert fixed["extra_days_needed"] == 0


def test_replanning_after_mastery_and_remediation(monkeypatch):
    monkeypatch.setattr("services.learning_service._run_assessment", lambda *a, **k: None)
    graph = _fractions_graph()
    ls = new_learning_session(
        {"skill_graph": graph, "summary": graph["summary"]},
        format_type="B",
        daily_minutes=20,
    )
    assert ls is not None
    initial_minutes = ls["schedule"]["remaining_minutes"]

    # 1. Master Equivalent Fractions -> remaining schedule shrinks and skips it.
    ls["lessons"]["equiv_fractions"] = {
        "content": "lesson",
        "exercise": {"format": "coding_challenge", "statement": "q", "grading_artifact": {}},
    }
    monkeypatch.setattr("services.learning_service.adapt_after_grade", lambda session, nid: [])
    ls, _, _ = grade(
        ls,
        "equiv_fractions",
        "answer",
        adjudicated_result={"status": "graded", "method": "execution", "passed": 4, "total": 4, "failures": []},
    )
    assert "equiv_fractions" in ls["schedule"]["completed_nodes"]
    assert ls["schedule"]["remaining_minutes"] < initial_minutes
    _assert_prerequisite_order(ls["schedule"], ls["skill_graph"])

    # 2. Struggle on Adding Fractions -> remedial node inserted & schedule recalculated ahead of it.
    ls["lessons"]["add_fractions"] = {
        "content": "lesson",
        "exercise": {"format": "coding_challenge", "statement": "q", "grading_artifact": {}},
    }

    def _inject_remedial(session, nid):
        remedial_node = {
            "id": "remedial_common_denom",
            "label": "Common Denominators Review",
            "description": "Practice finding common denominators",
            "level": "foundational",
        }
        session["skill_graph"]["nodes"].append(remedial_node)
        session["skill_graph"]["edges"].append(
            {"source": "remedial_common_denom", "target": nid, "relation": "prerequisite"}
        )
        session["node_state"]["remedial_common_denom"] = {
            "status": "available",
            "best_score": 0,
            "attempts": 0,
            "weaknesses": [],
            "last_feedback": None,
        }
        return ["remedial_common_denom"]

    monkeypatch.setattr("services.learning_service.adapt_after_grade", _inject_remedial)
    ls, new_ids, _ = grade(
        ls,
        "add_fractions",
        "wrong",
        adjudicated_result={"status": "graded", "method": "execution", "passed": 1, "total": 4, "failures": ["a", "b", "c"]},
    )
    assert new_ids == ["remedial_common_denom"]
    scheduled_unit_ids = [
        u["unit_id"] for day in ls["schedule"]["days"] for u in day["units"]
    ]
    assert any(uid.startswith("remedial_common_denom") for uid in scheduled_unit_ids)
    _assert_prerequisite_order(ls["schedule"], ls["skill_graph"])

    # 3. Switch from 20 -> 60 min/day and mark Day 1 missed.
    replan_session_schedule(ls, daily_minutes=60, missed_days=[0])
    assert ls["schedule"]["daily_minutes"] == 60
    assert ls["schedule"]["days"][0]["is_missed"] is True
    assert ls["schedule"]["days"][0]["units"] == []
    _assert_prerequisite_order(ls["schedule"], ls["skill_graph"])


@pytest.fixture
def api_client(monkeypatch):
    _memory_singleton._store.clear()
    if hasattr(_memory_singleton, "_grading_records"):
        _memory_singleton._grading_records.clear()

    monkeypatch.setattr("services.learning_service._run_assessment", lambda *a, **k: None)
    graph = _fractions_graph()
    monkeypatch.setattr(
        routes,
        "start_session",
        lambda query, fmt="B", **kwargs: {
            "route": "SCOUT",
            "learning_session": new_learning_session(
                {"skill_graph": graph, "summary": graph["summary"]},
                format_type=fmt,
                daily_minutes=kwargs.get("daily_minutes"),
                target_date=kwargs.get("target_date"),
            ),
            "final_content": None,
            "exercise": None,
        },
    )
    yield TestClient(app)
    _memory_singleton._store.clear()


def test_schedule_api_create_and_replan_demo_flow(api_client):
    create_resp = api_client.post(
        "/sessions",
        json={
            "user_id": "rahul",
            "query": "Learn fractions",
            "format_type": "B",
            "daily_minutes": 20,
        },
    )
    assert create_resp.status_code == 200
    body = create_resp.json()
    sid = body["session_id"]
    sched20 = body["learning_session"]["schedule"]
    assert sched20["daily_minutes"] == 20
    days_at_20 = sched20["estimated_days"]

    # Demo step 1: switch 20 -> 60 min/day
    patch60 = api_client.patch(
        f"/sessions/rahul/{sid}/schedule",
        json={"daily_minutes": 60},
    )
    assert patch60.status_code == 200
    sched60 = patch60.json()["learning_session"]["schedule"]
    assert sched60["daily_minutes"] == 60
    assert sched60["estimated_days"] < days_at_20

    # Demo step 2: mark Day 0 missed
    patch_missed = api_client.patch(
        f"/sessions/rahul/{sid}/schedule",
        json={"add_missed_day": 0},
    )
    assert patch_missed.status_code == 200
    sched_missed = patch_missed.json()["learning_session"]["schedule"]
    assert sched_missed["missed_days"] == [0]
    assert sched_missed["days"][0]["is_missed"] is True
    assert sched_missed["days"][0]["units"] == []

    # Invalid target date returns 422 validation error
    bad = api_client.patch(
        f"/sessions/rahul/{sid}/schedule",
        json={"target_date": "not-a-date"},
    )
    assert bad.status_code == 422

    # Cross-tenant guard returns 403 when authenticated as rahul accessing other-user's route
    rahul_token = create_access_token("rahul", "rahul@example.com")
    forbidden = api_client.patch(
        f"/sessions/other-user/{sid}/schedule",
        json={"daily_minutes": 30},
        headers={"Authorization": f"Bearer {rahul_token}"},
    )
    assert forbidden.status_code == 403


def test_empty_graph_and_edge_case_inputs():
    from services.roadmap_scheduler import MIN_DAILY_MINUTES, DEFAULT_DAILY_MINUTES

    empty = solve_roadmap_schedule({"nodes": [], "edges": []})
    assert empty["status"] == "completed"
    assert empty["feasible"] is True
    assert empty["remaining_units"] == 0
    assert empty["remaining_minutes"] == 0
    assert empty["days"] == []
    assert empty["feasibility_note"] == "No skills in this roadmap to schedule."

    graph = _fractions_graph()
    # Explicit 0 daily_minutes clamps to MIN_DAILY_MINUTES rather than reverting to DEFAULT_DAILY_MINUTES
    zero_daily = solve_roadmap_schedule(graph, daily_minutes=0, missed_days=[True, False, -1, 0])
    assert zero_daily["daily_minutes"] == MIN_DAILY_MINUTES
    assert zero_daily["missed_days"] == [0]
    assert zero_daily["days"][0]["is_missed"] is True

    bool_daily = solve_roadmap_schedule(graph, daily_minutes=False)
    assert bool_daily["daily_minutes"] == DEFAULT_DAILY_MINUTES

    # Target date strictly before start date -> infeasible target with no crash
    past_target = solve_roadmap_schedule(
        graph,
        daily_minutes=30,
        start_date="2026-12-10",
        target_date="2026-12-09",
    )
    assert past_target["status"] == "infeasible_target"
    assert past_target["feasible"] is False
    assert past_target["extra_days_needed"] > 0
    assert past_target["recommended_daily_minutes"] is None

    # Every day inside target window marked missed -> infeasible with None recommended daily minutes
    all_missed = solve_roadmap_schedule(
        graph,
        daily_minutes=30,
        start_date="2026-12-01",
        target_date="2026-12-02",
        missed_days=[0, 1],
    )
    assert all_missed["status"] == "infeasible_target"
    assert all_missed["feasible"] is False
    assert all_missed["recommended_daily_minutes"] is None


def test_replan_session_schedule_ignores_bool_missed_days(monkeypatch):
    monkeypatch.setattr("services.learning_service._run_assessment", lambda *a, **k: None)
    graph = _fractions_graph()
    ls = new_learning_session({"skill_graph": graph, "summary": graph["summary"]}, format_type="B")
    replan_session_schedule(ls, missed_days=[True, 1], add_missed_day=False)
    assert ls["schedule_config"]["missed_days"] == [1]
    assert ls["schedule"]["missed_days"] == [1]


def test_large_12_node_dag_schedules_all_units_and_survives_solver_unknown(monkeypatch):
    from ortools.sat.python import cp_model
    import services.roadmap_scheduler as rs

    nodes = [
        {"id": f"n{i}", "label": f"Skill {i}", "description": f"Skill {i}", "level": "foundational" if i < 4 else "intermediate"}
        for i in range(12)
    ]
    edges = [
        {"source": "n0", "target": "n1", "relation": "prerequisite"},
        {"source": "n1", "target": "n2", "relation": "prerequisite"},
        {"source": "n1", "target": "n3", "relation": "prerequisite"},
        {"source": "n1", "target": "n4", "relation": "prerequisite"},
        {"source": "n3", "target": "n5", "relation": "prerequisite"},
        {"source": "n3", "target": "n6", "relation": "prerequisite"},
        {"source": "n4", "target": "n7", "relation": "prerequisite"},
        {"source": "n5", "target": "n8", "relation": "prerequisite"},
        {"source": "n6", "target": "n9", "relation": "prerequisite"},
        {"source": "n7", "target": "n10", "relation": "prerequisite"},
        {"source": "n8", "target": "n11", "relation": "prerequisite"},
        {"source": "n9", "target": "n11", "relation": "prerequisite"},
        {"source": "n10", "target": "n11", "relation": "prerequisite"},
    ]
    graph = {"summary": "12-Node DAG", "nodes": nodes, "edges": edges}

    sched = solve_roadmap_schedule(graph, format_type="A", daily_minutes=45, start_date="2026-12-16")
    assert sched["status"] == "optimal"
    assert sched["feasible"] is True
    assert sched["remaining_units"] == 24
    scheduled_count = sum(len(d["units"]) for d in sched["days"])
    assert scheduled_count == 24
    _assert_prerequisite_order(sched, graph)

    # Simulate CP-SAT returning UNKNOWN (timeout): must never drop units or return empty days
    orig_solve = cp_model.CpSolver.solve
    monkeypatch.setattr(cp_model.CpSolver, "solve", lambda self, model: cp_model.UNKNOWN)
    fallback_sched = rs.solve_roadmap_schedule(graph, format_type="A", daily_minutes=45, start_date="2026-12-16")
    monkeypatch.setattr(cp_model.CpSolver, "solve", orig_solve)
    assert fallback_sched["remaining_units"] == 24
    assert sum(len(d["units"]) for d in fallback_sched["days"]) == 24
    _assert_prerequisite_order(fallback_sched, graph)
