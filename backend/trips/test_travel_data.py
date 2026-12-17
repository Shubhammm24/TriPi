import json
from decimal import Decimal
from unittest.mock import patch

import pytest
from langchain_core.messages import AIMessage, ToolMessage
from rest_framework.test import APIClient

from trips.extraction import validate_plan
from trips.models import AgentTask, Itinerary, TripPreferences
from trips.serializers import GenerateRequestSerializer
from trips.tasks import run_agent_task, _invoke_agent
from tools.places import places_search
from tools.flights import flight_search
from tools.hotels import hotel_search


def trip(**changes):
    return {"destination": "Paris", "origin": "Mumbai", "budget": "₹1,50,000",
            "start_date": "2099-02-10", "end_date": "2099-02-13", **changes}


def plan():
    return {
        "places": [{"name": "Louvre", "lat": 48.86, "lon": 2.33, "day": 2,
                    "category": "attraction", "currency": "INR", "cost": 300}],
        "budget_summary": {"currency": "INR", "user_budget": 1, "total_estimated": 999999,
                           "breakdown": {"food": 200, "accommodation": 500, "transport": 100,
                                         "activities": 300, "miscellaneous": 0}},
    }


@pytest.mark.parametrize("changes", [
    {"budget": "1,0"}, {"budget": "-100"}, {"budget": "NaN"}, {"budget": "0"},
    {"budget": "1.001"}, {"budget": "JPY 1.5"}, {"budget_currency": "USD"},
    {"start_date": "2099-02-29"}, {"start_date": "2000-01-01"},
    {"end_date": "2099-02-09"}, {"end_date": "2099-03-15"}, {"duration": 4},
    {"interests": ["x"] * 21}, {"destination": "x" * 201},
])
def test_invalid_trip(changes):
    assert not GenerateRequestSerializer(data=trip(**changes)).is_valid()


@pytest.mark.parametrize("budget,code", [("₹1,50,000", "INR"), ("$150,000", "USD"), ("EUR 150000", "EUR")])
def test_derived_duration_and_budget(budget, code):
    serializer = GenerateRequestSerializer(data=trip(budget=budget, end_date="2099-02-10"))
    assert serializer.is_valid(), serializer.errors
    assert serializer.validated_data["budget_amount"] == Decimal("150000")
    assert serializer.validated_data["budget_currency"] == code
    assert serializer.validated_data["duration"] == 1


@pytest.mark.parametrize("changes", [{"lat": 91}, {"lon": -181}, {"lat": float("nan")},
                                    {"day": 4}, {"day": 0}, {"name": ""}, {"cost": -1},
                                    {"currency": "USD"}, {"lat": 0, "lon": 0}])
def test_invalid_places(changes):
    raw = plan()
    raw["places"][0].update(changes)
    with pytest.raises(ValueError):
        validate_plan(raw, 150000, "INR", 3)


@pytest.mark.parametrize("bad", [-1, "abc", float("inf"), 0.005, True])
def test_invalid_breakdown(bad):
    raw = plan()
    raw["budget_summary"]["breakdown"]["food"] = bad
    with pytest.raises(ValueError):
        validate_plan(raw, 150000, "INR", 3)


@pytest.mark.django_db
@pytest.mark.parametrize("valid", [True, False])
def test_generate_and_poll_full_plan(valid):
    client = APIClient()
    text = "Paris " * 1600 + "LAST STOP"
    with patch("trips.tasks.run_agent_task.delay") as dispatch:
        dispatch.return_value.id = "queued"
        response = client.post("/api/generate", trip(), format="json")
    assert response.status_code == 202
    prefs = TripPreferences.objects.get()
    assert prefs.budget_amount == 150000 and prefs.budget_currency == "INR"
    task = AgentTask.objects.get()
    with patch("trips.tasks._invoke_agent", return_value=(text, [], 10)), \
         patch("trips.extraction.ChatGoogleGenerativeAI") as model:
        model.return_value.invoke.return_value = AIMessage(
            content=[{"type": "text", "text": json.dumps(plan()) if valid else "bad"}],
            usage_metadata={"input_tokens": 20, "output_tokens": 5, "total_tokens": 25})
        run_agent_task.run(str(task.pk))
        run_agent_task.run(str(task.pk))
        assert model.return_value.invoke.call_count == 1
        assert "LAST STOP" in model.return_value.invoke.call_args.args[0]
    result = client.get(f"/api/tasks/{task.pk}/", HTTP_X_GUEST_TOKEN=response.data["guest_token"]).data["result"]
    assert result["itinerary"] == text
    assert result["structured_data"] == Itinerary.objects.get().structured_data
    if valid:
        summary = result["structured_data"]["budget_summary"]
        assert summary["user_budget"] == 150000
        assert summary["total_estimated"] == 1100
        assert AgentTask.objects.get().tokens_used == 35
    else:
        assert result["extraction_error"] and result["structured_data"] is None


def test_attractions_key_only_tag():
    with patch("tools.places.httpx.Client") as http:
        client = http.return_value.__enter__.return_value
        client.get.return_value.json.return_value = [{"lat": "48", "lon": "2"}]
        client.post.return_value.json.return_value = {"elements": [{"tags": {"name": "Louvre"}}]}
        assert "Louvre" in places_search.invoke({"destination": "Paris"})
        assert 'node["historic"]' in client.post.call_args.kwargs["data"]["data"]


def test_flight_minutes(monkeypatch):
    monkeypatch.setenv("SERPAPI_API_KEY", "dummy")
    with patch("tools.flights.httpx.Client") as http:
        http.return_value.__enter__.return_value.get.return_value.json.return_value = {
            "best_flights": [{"total_duration": 155, "flights": [{"airline": "Example"}]}]}
        assert "2h 35m" in flight_search.invoke({"origin": "DEL", "destination": "BOM", "date": "2099-01-01"})


@pytest.mark.parametrize("env,host,label", [("test", "test.api.amadeus.com", "Test data"),
                                            ("production", "api.amadeus.com", "Live Amadeus")])
def test_hotel_environment(monkeypatch, env, host, label):
    monkeypatch.setenv("AMADEUS_ENV", env)
    monkeypatch.setenv("AMADEUS_API_KEY", "dummy")
    monkeypatch.setenv("AMADEUS_API_SECRET", "dummy")
    with patch("tools.hotels.httpx.Client") as http:
        client = http.return_value.__enter__.return_value
        client.post.return_value.json.return_value = {"access_token": "dummy"}
        client.get.return_value.json.side_effect = [{"data": [{"hotelId": "abc"}]},
            {"data": [{"hotel": {"name": "Test"}, "offers": [{"price": {"total": "120"}}]}]}]
        output = hotel_search.invoke({"city": "PAR", "checkin": "2099-02-10", "checkout": "2099-02-13"})
        assert label in output and "for the stay" in output
        for call in client.post.call_args_list + client.get.call_args_list:
            assert call.args[0].startswith(f"https://{host}/")


def test_sources_distinguish_fallbacks():
    sources = []
    with patch("trips.tasks._get_agent") as agent:
        agent.return_value.invoke.return_value = {"messages": [
            ToolMessage(content=content, name="lookup", tool_call_id=str(i))
            for i, content in enumerate(["[live] result", "[test] result", "[guide] tip", "API failed"])
        ] + [AIMessage(content="Plan")]}
        _invoke_agent([], "thread", sources)
    assert [s["status"] for s in sources] == ["Live lookup", "Test data", "Saved guide", "Unavailable"]


def test_repeated_ingestion_updates_and_removes_stale_chunks(tmp_path, monkeypatch):
    from rag import ingest
    monkeypatch.setattr(ingest, "DATA_DIR", tmp_path)
    guide = tmp_path / "guide.md"
    guide.write_text("First guide. " * 100, encoding="utf-8")
    with patch("rag.ingest.get_vector_store") as store:
        db = store.return_value
        db.get.return_value = {"ids": []}
        ingest.ingest_documents()
        first = db.add_documents.call_args.kwargs["ids"]
        db.get.return_value = {"ids": first}
        ingest.ingest_documents()
        assert db.add_documents.call_args.kwargs["ids"] == first
        db.delete.assert_not_called()
        guide.write_text("Shorter updated guide.", encoding="utf-8")
        ingest.ingest_documents()
        assert db.add_documents.call_args.kwargs["ids"] == first[:1]
        assert db.delete.call_args.kwargs["ids"] == sorted(first[1:])


def test_chroma_persistence_without_network(tmp_path, monkeypatch):
    from langchain_core.embeddings import DeterministicFakeEmbedding
    from rag import ingest, store
    guides = tmp_path / "guides"
    guides.mkdir()
    guide = guides / "food.md"
    guide.write_text("Original tips", encoding="utf-8")
    monkeypatch.setattr(ingest, "DATA_DIR", guides)
    monkeypatch.setenv("TRIPI_RAG_DIR", str(tmp_path / "index"))
    monkeypatch.setattr(store, "get_embeddings", lambda key: DeterministicFakeEmbedding(size=16))
    ingest.ingest_documents()
    guide.write_text("Updated tips", encoding="utf-8")
    ingest.ingest_documents()
    assert store.get_vector_store().get()["documents"] == ["Updated tips"]


@pytest.mark.django_db
def test_equal_timestamps_keep_question_before_answer():
    from django.utils import timezone
    from trips.models import Message, Session
    from trips.tasks import conversation
    from uuid import UUID
    session = Session.objects.create()
    task = AgentTask.objects.create(session=session, task_type="chat", prompt="Next")
    Message.objects.create(session=session, id=UUID(int=2), role="user", content="Question")
    Message.objects.create(session=session, id=UUID(int=1), role="assistant", content="Answer")
    session.messages.update(created_at=timezone.now())
    assert list(session.messages.values_list("content", flat=True)) == ["Question", "Answer"]
    assert [m.content for m in conversation(task)[:2]] == ["Question", "Answer"]
