"""Time-aware roadmap planning using Google OR-Tools CP-SAT.

Decomposes a MindMorph skill dependency graph into manageable study/practice learning units
and solves a constrained schedule respecting:
- Learner daily availability (minutes per day)
- Optional target date / horizon
- Missed or blocked days (capacity = 0)
- Intra-node order (concept study before practice) and inter-node prerequisite DAG edges
- Replanning after progress (mastered nodes skipped, remedial nodes inserted)
- Feasibility analysis with exact extra days / daily minutes needed when a target date is too tight
"""
from __future__ import annotations

import heapq
import logging
import math
import time
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Optional

from ortools.sat.python import cp_model

from graph.skill_graph_adapt import prune_dangling_edges

logger = logging.getLogger(__name__)

DEFAULT_DAILY_MINUTES = 30
MIN_DAILY_MINUTES = 5
MAX_DAILY_MINUTES = 480

_LEVEL_DEFAULT_MINUTES = {
    "foundational": 20,
    "intermediate": 30,
    "advanced": 45,
}
_FORMAT_MULTIPLIER = {
    "A": 0.6,
    "B": 1.0,
    "C": 1.5,
}


@dataclass
class LearningUnit:
    """An atomic schedulable learning block belonging to one skill node."""

    unit_id: str
    node_id: str
    node_label: str
    title: str
    kind: str  # "study" | "practice" | "remedial"
    duration_minutes: int
    prereq_unit_ids: list[str] = field(default_factory=list)
    part_index: int = 1
    part_total: int = 1


def _parse_iso_date(value: Optional[str]) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        return None


def _estimate_node_minutes(node: dict, format_type: str = "B") -> int:
    """Return estimated study + practice minutes for a skill node."""
    explicit = node.get("estimated_minutes")
    if isinstance(explicit, (int, float)) and explicit > 0:
        return max(5, int(round(explicit)))

    node_id = str(node.get("id", "")).lower()
    label = str(node.get("label", "")).lower()
    if node.get("is_remedial") or "remedial" in node_id or "remedial" in label:
        base = 15
    else:
        level = str(node.get("level") or "intermediate").lower()
        base = _LEVEL_DEFAULT_MINUTES.get(level, 30)

    mult = _FORMAT_MULTIPLIER.get(str(format_type or "B").upper(), 1.0)
    return max(10, int(round(base * mult)))


def _split_unit_if_needed(
    base_id: str,
    node_id: str,
    node_label: str,
    base_title: str,
    kind: str,
    total_minutes: int,
    daily_minutes: int,
    initial_prereqs: list[str],
) -> list[LearningUnit]:
    """Split a learning unit into sequential parts if it exceeds daily_minutes."""
    cap = max(MIN_DAILY_MINUTES, daily_minutes)
    if total_minutes <= cap:
        return [
            LearningUnit(
                unit_id=base_id,
                node_id=node_id,
                node_label=node_label,
                title=base_title,
                kind=kind,
                duration_minutes=max(1, total_minutes),
                prereq_unit_ids=list(initial_prereqs),
            )
        ]

    parts = math.ceil(total_minutes / cap)
    base_chunk = total_minutes // parts
    remainder = total_minutes % parts
    result: list[LearningUnit] = []
    prev_id: Optional[str] = None
    for idx in range(parts):
        dur = base_chunk + (1 if idx < remainder else 0)
        uid = f"{base_id}_p{idx + 1}"
        prereqs = list(initial_prereqs) if idx == 0 else [prev_id]  # type: ignore[list-item]
        result.append(
            LearningUnit(
                unit_id=uid,
                node_id=node_id,
                node_label=node_label,
                title=f"{base_title} ({idx + 1}/{parts})",
                kind=kind,
                duration_minutes=max(1, dur),
                prereq_unit_ids=prereqs,
                part_index=idx + 1,
                part_total=parts,
            )
        )
        prev_id = uid
    return result


def _acyclic_edges(node_ids: list[str], edges: list[dict]) -> list[tuple[str, str]]:
    """Return directed (source, target) pairs guaranteed to form a DAG."""
    adj: dict[str, list[str]] = {nid: [] for nid in node_ids}
    valid_pairs: list[tuple[str, str]] = []
    for e in edges:
        src, tgt = e.get("source"), e.get("target")
        if src in adj and tgt in adj and src != tgt:
            valid_pairs.append((src, tgt))

    def _reachable(start: str, goal: str) -> bool:
        seen = {start}
        stack = [start]
        while stack:
            cur = stack.pop()
            if cur == goal:
                return True
            for nxt in adj[cur]:
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        return False

    kept: list[tuple[str, str]] = []
    for src, tgt in valid_pairs:
        if (src, tgt) in kept:
            continue
        if _reachable(tgt, src):
            logger.warning("roadmap_scheduler: dropping cyclic edge %s -> %s", src, tgt)
            continue
        adj[src].append(tgt)
        kept.append((src, tgt))
    return kept


def decompose_skill_graph_into_units(
    skill_graph: dict,
    node_state: Optional[dict] = None,
    format_type: str = "B",
    daily_minutes: int = DEFAULT_DAILY_MINUTES,
) -> tuple[list[LearningUnit], list[str]]:
    """Convert unmastered skill nodes into ordered study & practice LearningUnits.

    Returns ``(units, completed_node_ids)``.
    """
    cleaned_graph, _ = prune_dangling_edges(skill_graph or {})
    nodes = cleaned_graph.get("nodes", []) or []
    edges = cleaned_graph.get("edges", []) or []
    state = node_state or {}

    completed_nodes: list[str] = []
    active_nodes: list[dict] = []
    for node in nodes:
        nid = node.get("id")
        if not nid:
            continue
        if state.get(nid, {}).get("status") == "mastered":
            completed_nodes.append(nid)
        else:
            active_nodes.append(node)

    active_ids = [n["id"] for n in active_nodes]
    dag_edges = _acyclic_edges(active_ids, edges)

    node_units: dict[str, list[LearningUnit]] = {}
    for node in active_nodes:
        nid = node["id"]
        label = node.get("label") or nid
        total_min = _estimate_node_minutes(node, format_type)
        is_remedial = bool(
            node.get("is_remedial")
            or "remedial" in nid.lower()
            or "remedial" in label.lower()
        )
        study_min = max(5, int(round(total_min * 0.55)))
        practice_min = max(5, total_min - study_min)

        study_kind = "remedial" if is_remedial else "study"
        study_title = f"{label} — Review" if is_remedial else f"{label} — Concept"
        study_parts = _split_unit_if_needed(
            base_id=f"{nid}__study",
            node_id=nid,
            node_label=label,
            base_title=study_title,
            kind=study_kind,
            total_minutes=study_min,
            daily_minutes=daily_minutes,
            initial_prereqs=[],
        )
        practice_parts = _split_unit_if_needed(
            base_id=f"{nid}__practice",
            node_id=nid,
            node_label=label,
            base_title=f"{label} — Practice",
            kind="practice",
            total_minutes=practice_min,
            daily_minutes=daily_minutes,
            initial_prereqs=[study_parts[-1].unit_id],
        )
        node_units[nid] = study_parts + practice_parts

    # Inter-node prerequisite: all units of source finish before target starts.
    for src, tgt in dag_edges:
        if src in node_units and tgt in node_units:
            src_last = node_units[src][-1].unit_id
            tgt_first = node_units[tgt][0]
            if src_last not in tgt_first.prereq_unit_ids:
                tgt_first.prereq_unit_ids.append(src_last)

    all_units: list[LearningUnit] = []
    for node in active_nodes:
        all_units.extend(node_units[node["id"]])
    return all_units, completed_nodes


def _topo_sort_units(units: list[LearningUnit]) -> list[LearningUnit]:
    """Return units in a deterministic topological order preserving skill grouping on ties."""
    n = len(units)
    if n <= 1:
        return list(units)
    idx_by_id = {u.unit_id: i for i, u in enumerate(units)}
    indegree = [0] * n
    dependents: list[list[int]] = [[] for _ in range(n)]
    for i, u in enumerate(units):
        seen_parents: set[int] = set()
        for pid in u.prereq_unit_ids:
            p_idx = idx_by_id.get(pid)
            if p_idx is not None and p_idx != i and p_idx not in seen_parents:
                seen_parents.add(p_idx)
                indegree[i] += 1
                dependents[p_idx].append(i)

    heap = [i for i in range(n) if indegree[i] == 0]
    heapq.heapify(heap)
    ordered_indices: list[int] = []
    visited: set[int] = set()
    while heap:
        cur = heapq.heappop(heap)
        ordered_indices.append(cur)
        visited.add(cur)
        for nxt in dependents[cur]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                heapq.heappush(heap, nxt)

    if len(ordered_indices) < n:
        for i in range(n):
            if i not in visited:
                ordered_indices.append(i)
    return [units[i] for i in ordered_indices]


def _greedy_pack(
    ordered_units: list[LearningUnit],
    daily_minutes: int,
    missed_days_set: set[int],
    max_days: Optional[int] = None,
) -> Optional[list[tuple[int, int, LearningUnit]]]:
    """Deterministic topological first-fit schedule used for horizon tightening and solver hints."""
    if not ordered_units:
        return []
    if any(u.duration_minutes > daily_minutes for u in ordered_units):
        return None
    day_used: dict[int, int] = {}
    assigned_day: dict[str, int] = {}
    scheduled: list[tuple[int, int, LearningUnit]] = []
    for idx, u in enumerate(ordered_units):
        d = max((assigned_day[pid] for pid in u.prereq_unit_ids if pid in assigned_day), default=0)
        while d in missed_days_set or day_used.get(d, 0) + u.duration_minutes > daily_minutes:
            d += 1
            if max_days is not None and d >= max_days:
                return None
        assigned_day[u.unit_id] = d
        day_used[d] = day_used.get(d, 0) + u.duration_minutes
        scheduled.append((d, idx, u))
    scheduled.sort(key=lambda item: (item[0], item[1]))
    return scheduled


def _solve_cp_sat(
    units: list[LearningUnit],
    daily_minutes: int,
    horizon_days: int,
    missed_days_set: set[int],
) -> Optional[list[tuple[int, int, LearningUnit]]]:
    """Solve day-assignment and intra-day sequence with OR-Tools CP-SAT.

    Returns ``[(day_index, seq_index, unit), ...]`` sorted by ``(day_index, seq_index)``,
    or ``None`` if infeasible within ``horizon_days``.
    """
    n = len(units)
    if n == 0:
        return []
    if horizon_days <= 0:
        return None

    active_days = sum(1 for d in range(horizon_days) if d not in missed_days_set)
    if active_days == 0:
        return None
    if any(u.duration_minutes > daily_minutes for u in units):
        return None
    if sum(u.duration_minutes for u in units) > active_days * daily_minutes:
        return None

    ordered = _topo_sort_units(units)
    greedy = _greedy_pack(ordered, daily_minutes, missed_days_set, max_days=horizon_days)
    idx_by_id = {u.unit_id: i for i, u in enumerate(ordered)}
    model = cp_model.CpModel()

    day = [model.new_int_var(0, horizon_days - 1, f"day_{i}") for i in range(n)]

    assign = [
        [model.new_bool_var(f"assign_{i}_{d}") for d in range(horizon_days)]
        for i in range(n)
    ]
    for i in range(n):
        model.add_exactly_one(assign[i])
        model.add(day[i] == sum(d * assign[i][d] for d in range(horizon_days)))

    for d in range(horizon_days):
        cap = 0 if d in missed_days_set else daily_minutes
        if cap == 0:
            for i in range(n):
                model.add(assign[i][d] == 0)
        else:
            model.add(
                sum(ordered[i].duration_minutes * assign[i][d] for i in range(n)) <= cap
            )

    for i, u in enumerate(ordered):
        for pid in u.prereq_unit_ids:
            p_idx = idx_by_id.get(pid)
            if p_idx is not None:
                model.add(day[p_idx] <= day[i])

    makespan = model.new_int_var(0, horizon_days - 1, "makespan")
    model.add_max_equality(makespan, day)
    if greedy is not None:
        greedy_last = max(d for d, _, _ in greedy)
        model.add(makespan <= greedy_last)
        for g_day, i, _ in greedy:
            model.add_hint(day[i], g_day)
            model.add_hint(assign[i][g_day], 1)

    model.minimize(makespan * (n * horizon_days + 1) + sum(day))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5.0
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        scheduled = [
            (solver.value(day[i]), i, ordered[i])
            for i in range(n)
        ]
        scheduled.sort(key=lambda item: (item[0], item[1]))
        return scheduled

    if status == cp_model.UNKNOWN and greedy is not None:
        logger.warning("roadmap_scheduler: CP-SAT hit time limit; using deterministic topological fallback")
        return greedy

    return None


def _find_min_daily_minutes_for_horizon(
    units: list[LearningUnit],
    horizon_days: int,
    missed_days_set: set[int],
    min_bound: int,
) -> Optional[int]:
    """Binary search for the smallest daily_minutes that makes horizon_days feasible."""
    active_days = sum(1 for d in range(horizon_days) if d not in missed_days_set)
    if active_days <= 0 or not units:
        return None
    total_min = sum(u.duration_minutes for u in units)
    lo = max(min_bound, math.ceil(total_min / active_days))
    hi = max(lo, total_min)
    best: Optional[int] = None
    while lo <= hi:
        mid = (lo + hi) // 2
        if _solve_cp_sat(units, mid, horizon_days, missed_days_set) is not None:
            best = mid
            hi = mid - 1
        else:
            lo = mid + 1
    return best


def _build_days_payload(
    scheduled: list[tuple[int, int, LearningUnit]],
    daily_minutes: int,
    start_dt: date,
    missed_days_set: set[int],
    total_days: int,
) -> list[dict[str, Any]]:
    by_day: dict[int, list[LearningUnit]] = {d: [] for d in range(total_days)}
    for d_idx, _, unit in scheduled:
        by_day.setdefault(d_idx, []).append(unit)

    days_out: list[dict[str, Any]] = []
    for d_idx in range(total_days):
        day_units = by_day.get(d_idx, [])
        is_missed = d_idx in missed_days_set
        cap = 0 if is_missed else daily_minutes
        allocated = sum(u.duration_minutes for u in day_units)
        days_out.append(
            {
                "day_index": d_idx,
                "day_number": d_idx + 1,
                "date": (start_dt + timedelta(days=d_idx)).isoformat(),
                "is_missed": is_missed,
                "capacity_minutes": cap,
                "allocated_minutes": allocated,
                "units": [
                    {
                        "unit_id": u.unit_id,
                        "node_id": u.node_id,
                        "node_label": u.node_label,
                        "title": u.title,
                        "kind": u.kind,
                        "duration_minutes": u.duration_minutes,
                        "part_index": u.part_index,
                        "part_total": u.part_total,
                    }
                    for u in day_units
                ],
            }
        )
    return days_out


def _schedule_envelope(
    *,
    status: str,
    feasible: bool,
    daily_minutes: int,
    start_dt: date,
    target_dt: Optional[date],
    missed_days_set: set[int],
    completed_nodes: list[str],
    units: list[LearningUnit],
    estimated_days: int,
    extra_days_needed: int,
    recommended_daily_minutes: Optional[int],
    feasibility_note: str,
    days: list[dict[str, Any]],
    started_at: float,
) -> dict[str, Any]:
    return {
        "status": status,
        "feasible": feasible,
        "daily_minutes": daily_minutes,
        "start_date": start_dt.isoformat(),
        "target_date": target_dt.isoformat() if target_dt else None,
        "missed_days": sorted(missed_days_set),
        "completed_nodes": completed_nodes,
        "remaining_units": len(units),
        "remaining_minutes": sum(u.duration_minutes for u in units),
        "estimated_days": estimated_days,
        "extra_days_needed": extra_days_needed,
        "recommended_daily_minutes": recommended_daily_minutes,
        "feasibility_note": feasibility_note,
        "days": days,
        "solver_time_ms": round((time.perf_counter() - started_at) * 1000, 2),
    }


def solve_roadmap_schedule(
    skill_graph: dict,
    node_state: Optional[dict] = None,
    format_type: str = "B",
    daily_minutes: Optional[int] = None,
    target_date: Optional[str] = None,
    start_date: Optional[str] = None,
    missed_days: Optional[list[int]] = None,
) -> dict[str, Any]:
    """Build a time-aware learning schedule using Google OR-Tools CP-SAT.

    Returns a JSON-serializable schedule dict containing daily unit assignments,
    feasibility status, and actionable recommendations when a target date is infeasible.
    """
    t0 = time.perf_counter()
    raw_daily = (
        DEFAULT_DAILY_MINUTES
        if daily_minutes is None or isinstance(daily_minutes, bool)
        else int(daily_minutes)
    )
    daily = max(MIN_DAILY_MINUTES, min(MAX_DAILY_MINUTES, raw_daily))
    start_dt = _parse_iso_date(start_date) or date.today()
    target_dt = _parse_iso_date(target_date)
    missed_set = {
        int(d)
        for d in (missed_days or [])
        if isinstance(d, int) and not isinstance(d, bool) and d >= 0
    }

    units, completed_nodes = decompose_skill_graph_into_units(
        skill_graph=skill_graph,
        node_state=node_state,
        format_type=format_type,
        daily_minutes=daily,
    )
    remaining_minutes = sum(u.duration_minutes for u in units)

    if not units:
        return _schedule_envelope(
            status="completed",
            feasible=True,
            daily_minutes=daily,
            start_dt=start_dt,
            target_dt=target_dt,
            missed_days_set=missed_set,
            completed_nodes=completed_nodes,
            units=units,
            estimated_days=0,
            extra_days_needed=0,
            recommended_daily_minutes=daily,
            feasibility_note=(
                "No skills in this roadmap to schedule."
                if not completed_nodes
                else "All skills in this roadmap are already mastered."
            ),
            days=[],
            started_at=t0,
        )

    greedy_unbounded = _greedy_pack(_topo_sort_units(units), daily, missed_set)
    unbounded_horizon = (
        (max(d for d, _, _ in greedy_unbounded) + 1)
        if greedy_unbounded
        else (math.ceil(remaining_minutes / daily) + len(units) + len(missed_set) + 14)
    )

    if target_dt is not None:
        target_days = (target_dt - start_dt).days + 1
        scheduled = (
            _solve_cp_sat(units, daily, target_days, missed_set)
            if target_days > 0
            else None
        )
        if scheduled is not None:
            last_day = max(d for d, _, _ in scheduled)
            days_payload = _build_days_payload(
                scheduled, daily, start_dt, missed_set, last_day + 1
            )
            return _schedule_envelope(
                status="optimal",
                feasible=True,
                daily_minutes=daily,
                start_dt=start_dt,
                target_dt=target_dt,
                missed_days_set=missed_set,
                completed_nodes=completed_nodes,
                units=units,
                estimated_days=last_day + 1,
                extra_days_needed=0,
                recommended_daily_minutes=daily,
                feasibility_note=(
                    f"Fits your schedule: {remaining_minutes} min across {last_day + 1} "
                    f"day(s) at {daily} min/day (target: {target_dt.isoformat()})."
                ),
                days=days_payload,
                started_at=t0,
            )

        # Target date is infeasible: solve unbounded to report exact extra time needed.
        fallback = _solve_cp_sat(units, daily, unbounded_horizon, missed_set) or []
        min_days_needed = (max(d for d, _, _ in fallback) + 1) if fallback else unbounded_horizon
        extra_days = max(1, min_days_needed - max(0, target_days))
        rec_daily = (
            _find_min_daily_minutes_for_horizon(
                units, max(1, target_days), missed_set, daily + 1
            )
            if target_days > 0
            else None
        )
        active_target_days = sum(
            1 for d in range(max(0, target_days)) if d not in missed_set
        )
        avail_minutes = active_target_days * daily

        note_parts = [
            f"Target date {target_dt.isoformat()} ({max(0, target_days)} day(s), "
            f"{avail_minutes} available min at {daily} min/day) cannot fit "
            f"{remaining_minutes} min of remaining lessons."
        ]
        if rec_daily is not None and rec_daily <= MAX_DAILY_MINUTES:
            note_parts.append(
                f"Increase study time to {rec_daily} min/day to finish on time, "
                f"or add {extra_days} extra day(s) ({min_days_needed} days total at {daily} min/day)."
            )
        else:
            note_parts.append(
                f"Add {extra_days} extra day(s) ({min_days_needed} days total at {daily} min/day)."
            )

        days_payload = _build_days_payload(
            fallback, daily, start_dt, missed_set, min_days_needed
        )
        return _schedule_envelope(
            status="infeasible_target",
            feasible=False,
            daily_minutes=daily,
            start_dt=start_dt,
            target_dt=target_dt,
            missed_days_set=missed_set,
            completed_nodes=completed_nodes,
            units=units,
            estimated_days=min_days_needed,
            extra_days_needed=extra_days,
            recommended_daily_minutes=rec_daily,
            feasibility_note=" ".join(note_parts),
            days=days_payload,
            started_at=t0,
        )

    scheduled = _solve_cp_sat(units, daily, unbounded_horizon, missed_set) or []
    last_day = max((d for d, _, _ in scheduled), default=0)
    days_payload = _build_days_payload(
        scheduled, daily, start_dt, missed_set, last_day + 1
    )
    return _schedule_envelope(
        status="optimal",
        feasible=True,
        daily_minutes=daily,
        start_dt=start_dt,
        target_dt=None,
        missed_days_set=missed_set,
        completed_nodes=completed_nodes,
        units=units,
        estimated_days=last_day + 1,
        extra_days_needed=0,
        recommended_daily_minutes=daily,
        feasibility_note=(
            f"Planned {remaining_minutes} min across {last_day + 1} day(s) at {daily} min/day."
        ),
        days=days_payload,
        started_at=t0,
    )
