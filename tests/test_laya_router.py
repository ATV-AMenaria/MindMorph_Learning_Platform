"""Tests for Laya primary router and OrchestratorAgent fallback behavior."""
import os
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.append(ROOT)

import services.routing.laya_router as laya_router
from agents.orchestrator.orchestrator_agent import OrchestratorAgent
from agents.orchestrator.orchestrator_agent_output_schema import Orchestrator_Output_Schema
from services.routing.laya_router import get_laya_classifier, is_laya_enabled, route_with_laya


@pytest.fixture(autouse=True)
def reset_laya_cache():
    laya_router._laya_classifier = None
    laya_router._laya_initialized = False
    yield
    laya_router._laya_classifier = None
    laya_router._laya_initialized = False


def test_is_laya_enabled_default():
    with patch.dict(os.environ, {}, clear=False):
        os.environ.pop("MINDMORPH_USE_LAYA", None)
        assert is_laya_enabled() is True


def test_is_laya_enabled_disabled():
    with patch.dict(os.environ, {"MINDMORPH_USE_LAYA": "0"}):
        assert is_laya_enabled() is False
    with patch.dict(os.environ, {"MINDMORPH_USE_LAYA": "false"}):
        assert is_laya_enabled() is False


def test_orchestrator_uses_laya_when_available(monkeypatch):
    """When Laya returns a valid route, Orchestrator uses it directly without calling LLM."""
    monkeypatch.setattr("agents.orchestrator.orchestrator_agent.route_with_laya", lambda q: "CONTENT")

    agent = OrchestratorAgent(push_to_langsmith=False)
    mock_llm = MagicMock()
    agent.structured_llm = mock_llm

    result = agent.route_query("Explain how pointers work in C")
    assert isinstance(result, Orchestrator_Output_Schema)
    assert result.Assigned_Agent == "CONTENT"
    assert "Laya local decision model" in result.Reasoning
    mock_llm.invoke.assert_not_called()


def test_orchestrator_falls_back_to_llm_when_laya_unavailable(monkeypatch):
    """When Laya returns None, Orchestrator seamlessly falls back to LLM router."""
    monkeypatch.setattr("agents.orchestrator.orchestrator_agent.route_with_laya", lambda q: None)

    agent = OrchestratorAgent(push_to_langsmith=False)
    mock_llm = MagicMock()
    mock_llm.invoke.return_value = Orchestrator_Output_Schema(
        Assigned_Agent="SCOUT",
        Reasoning="LLM decided user needs a new roadmap."
    )
    agent.structured_llm = mock_llm

    result = agent.route_query("Teach me Docker from scratch")
    assert isinstance(result, Orchestrator_Output_Schema)
    assert result.Assigned_Agent == "SCOUT"
    assert "LLM decided" in result.Reasoning
    mock_llm.invoke.assert_called_once()


def test_orchestrator_falls_back_to_llm_when_laya_raises_exception(monkeypatch):
    """When Laya raises an unexpected exception, Orchestrator catches it and falls back to LLM."""
    def _raise(q):
        raise RuntimeError("Model weight corruption or out of memory")

    monkeypatch.setattr("agents.orchestrator.orchestrator_agent.route_with_laya", _raise)

    agent = OrchestratorAgent(push_to_langsmith=False)
    mock_llm = MagicMock()
    mock_llm.invoke.return_value = Orchestrator_Output_Schema(
        Assigned_Agent="EXERCISE",
        Reasoning="LLM exercise selection."
    )
    agent.structured_llm = mock_llm

    result = agent.route_query("Give me 5 exercises on recursion")
    assert isinstance(result, Orchestrator_Output_Schema)
    assert result.Assigned_Agent == "EXERCISE"
    mock_llm.invoke.assert_called_once()


def test_orchestrator_validates_empty_query():
    agent = OrchestratorAgent(push_to_langsmith=False)
    with pytest.raises(ValueError):
        agent.route_query("")
    with pytest.raises(ValueError):
        agent.route_query("   ")


def test_get_laya_classifier_returns_loaded_instance_on_first_call(monkeypatch):
    """Regression: get_laya_classifier() must return the classifier on the first call and cache it."""
    fake_clf = MagicMock()
    from_pretrained = MagicMock(return_value=fake_clf)
    fake_module = SimpleNamespace(LayaClassifier=SimpleNamespace(from_pretrained=from_pretrained))
    monkeypatch.setenv("MINDMORPH_USE_LAYA", "1")
    monkeypatch.setenv("MINDMORPH_LAYA_MODEL", "custom/laya-model")
    monkeypatch.setitem(sys.modules, "laya", fake_module)

    first = get_laya_classifier()
    second = get_laya_classifier()

    assert first is fake_clf
    assert second is fake_clf
    from_pretrained.assert_called_once_with("custom/laya-model")


def test_get_laya_classifier_disabled_does_not_poison_cache(monkeypatch):
    fake_clf = MagicMock()
    from_pretrained = MagicMock(return_value=fake_clf)
    fake_module = SimpleNamespace(LayaClassifier=SimpleNamespace(from_pretrained=from_pretrained))
    monkeypatch.setitem(sys.modules, "laya", fake_module)

    monkeypatch.setenv("MINDMORPH_USE_LAYA", "0")
    assert get_laya_classifier() is None
    from_pretrained.assert_not_called()

    monkeypatch.setenv("MINDMORPH_USE_LAYA", "1")
    assert get_laya_classifier() is fake_clf
    from_pretrained.assert_called_once()


def test_get_laya_classifier_handles_missing_package_and_load_error(monkeypatch):
    monkeypatch.setenv("MINDMORPH_USE_LAYA", "1")
    monkeypatch.setitem(sys.modules, "laya", None)
    assert get_laya_classifier() is None

    laya_router._laya_initialized = False
    from_pretrained = MagicMock(side_effect=RuntimeError("weights corrupt"))
    monkeypatch.setitem(sys.modules, "laya", SimpleNamespace(LayaClassifier=SimpleNamespace(from_pretrained=from_pretrained)))
    assert get_laya_classifier() is None


@pytest.mark.parametrize("prediction,expected", [
    (SimpleNamespace(best_choice="SCOUT", confidence=0.95), "SCOUT"),
    (" content ", "CONTENT"),
    ({"choice": "exercise"}, "EXERCISE"),
    ({"best_choice": "SCOUT"}, "SCOUT"),
    (SimpleNamespace(best_choice="UNKNOWN"), None),
])
def test_route_with_laya_outputs_and_validation(monkeypatch, prediction, expected):
    fake_clf = MagicMock()
    fake_clf.predict_choice.return_value = prediction
    fake_module = SimpleNamespace(LayaClassifier=SimpleNamespace(from_pretrained=MagicMock(return_value=fake_clf)))
    monkeypatch.setenv("MINDMORPH_USE_LAYA", "1")
    monkeypatch.setitem(sys.modules, "laya", fake_module)

    assert route_with_laya("Teach me SQL joins") == expected


def test_route_with_laya_handles_blank_query_and_predict_exception(monkeypatch):
    assert route_with_laya("   ") is None

    fake_clf = MagicMock()
    fake_clf.predict_choice.side_effect = RuntimeError("OOM")
    fake_module = SimpleNamespace(LayaClassifier=SimpleNamespace(from_pretrained=MagicMock(return_value=fake_clf)))
    monkeypatch.setenv("MINDMORPH_USE_LAYA", "1")
    monkeypatch.setitem(sys.modules, "laya", fake_module)

    assert route_with_laya("Learn Python") is None
