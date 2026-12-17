"""Durable job and recovery regressions; providers and broker are mocked."""
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.db import transaction, IntegrityError
from django.test import override_settings
from django.utils import timezone
from langchain_core.messages import AIMessage, ToolMessage

from trips.models import AgentTask, Session, Message, Itinerary, TripPreferences
from trips.tasks import _claim, _finish, _invoke_agent, conversation, recover_stuck_tasks, run_agent_task

pytestmark = pytest.mark.django_db


def job(session=None, kind="generate", prompt="Plan Paris"):
    return AgentTask.objects.create(session=session or Session.objects.create(),
                                    task_type=kind, prompt=prompt, status="queued")


@override_settings(FREE_DEMO=True)
def test_free_demo_runs_after_commit_without_broker(django_capture_on_commit_callbacks):
    from trips.tasks import demo_wakeup, publish_task, scan_jobs

    task = job()
    demo_wakeup.clear()
    with patch("trips.tasks.run_agent_task.delay") as delay:
        with django_capture_on_commit_callbacks(execute=True):
            publish_task(task)
            assert not demo_wakeup.is_set()
        assert demo_wakeup.is_set()
        demo_wakeup.clear()
        delay.assert_not_called()
    with patch("trips.tasks._invoke_agent", side_effect=[TimeoutError(), ("Paris", [], 42)]) as invoke:
        def deliver(row):
            run_agent_task.run(str(row.pk))

        scan_jobs(deliver)
        task.refresh_from_db()
        assert task.status == "retrying"
        scan_jobs(deliver)
        assert invoke.call_count == 1
        AgentTask.objects.filter(pk=task.pk).update(available_at=timezone.now())
        scan_jobs(deliver)
        task.refresh_from_db()
        assert task.status == "completed"
        assert task.result["itinerary"] == "Paris"


def test_redelivery_does_not_call_provider_or_duplicate_results():
    task = job()
    with patch("trips.tasks._invoke_agent", return_value=("Full plan", ["weather"], 120)) as invoke:
        run_agent_task.run(str(task.pk))
        run_agent_task.run(str(task.pk))
    assert invoke.call_count == 1
    assert Message.objects.filter(task=task).count() == 2
    assert Itinerary.objects.filter(task=task).count() == 1
    task.refresh_from_db()
    assert task.status == "completed"
    assert task.tokens_used == 120
    assert task.duration_seconds >= 0
    assert task.run_token is None


def test_chat_keeps_itinerary_and_refine_versions_it():
    initial = job()
    with patch("trips.tasks._invoke_agent", return_value=("Original plan", [], None)):
        run_agent_task.run(str(initial.pk))
    chat = job(initial.session, "chat", "Which pass?")
    with patch("trips.tasks._invoke_agent", return_value=("Buy a day pass", [], 40)):
        run_agent_task.run(str(chat.pk))
    assert Itinerary.objects.count() == 1
    refined = job(initial.session, "refine", "Add museum")
    with patch("trips.tasks._invoke_agent", return_value=("Updated full plan", [], 60)):
        run_agent_task.run(str(refined.pk))
    assert list(Itinerary.objects.values_list("version", flat=True)) == [2, 1]
    assert Message.objects.count() == 6


def test_fifo_and_duplicate_active_claims():
    first = job()
    second = AgentTask.objects.create(session=first.session, task_type="refine",
                                      status="queued", prompt="Edit", created_at=first.created_at)
    assert second.created_at > first.created_at
    assert _claim(second.pk) is None
    claimed = _claim(first.pk)
    assert claimed
    assert _claim(first.pk) is None
    assert _claim(second.pk) is None
    assert _finish(first.pk, claimed.run_token, "plan", [], None, 1)
    assert _claim(second.pk)


def test_failed_commit_rolls_back_all_content():
    task = _claim(job().pk)
    with patch("trips.tasks.Itinerary.objects.create", side_effect=IntegrityError("storage failure")):
        with pytest.raises(IntegrityError):
            _finish(task.pk, task.run_token, "plan", [], 30, 1)
    assert Message.objects.count() == 0
    task.refresh_from_db()
    assert task.status == "running"
    assert _finish(task.pk, task.run_token, "plan", [], 30, 1)
    assert Message.objects.count() == 2


def test_expired_worker_cannot_save_after_recovery():
    task = _claim(job().pk)
    old_token = task.run_token
    AgentTask.objects.filter(pk=task.pk).update(lease_expires_at=timezone.now() - timedelta(seconds=1))
    with patch("trips.tasks.publish_task"):
        recover_stuck_tasks.run()
    assert not _finish(task.pk, old_token, "stale", [], None, 1)
    new_claim = _claim(task.pk)
    assert new_claim.run_token != old_token
    assert _finish(task.pk, new_claim.run_token, "fresh", [], 20, 1)
    assert Itinerary.objects.get().content == "fresh"


def test_retry_does_not_persist_failed_turns():
    task = job()
    with patch("trips.tasks._invoke_agent", side_effect=[RuntimeError("temporary"), ("plan", [], 10)]) as invoke:
        run_agent_task.run(str(task.pk))
    task.refresh_from_db()
    assert task.status == "completed" and task.attempts == 2
    assert Message.objects.count() == 2
    assert invoke.call_count == 2


def test_final_failure_is_sanitized_and_keeps_previous_plan():
    task = job(kind="refine")
    Itinerary.objects.create(session=task.session, content="Original", version=1)
    with patch("trips.tasks._invoke_agent", side_effect=RuntimeError("secret-provider-url")):
        run_agent_task.run(str(task.pk))
    task.refresh_from_db()
    task.session.refresh_from_db()
    assert task.status == "failed" and task.completed_at
    assert "secret" not in task.error
    assert Message.objects.count() == 0
    assert Itinerary.objects.get().content == "Original"
    assert task.session.status == "completed"


def test_recovery_republishes_missed_deliveries_and_times_out_old_queue():
    fresh = job()
    old = job()
    AgentTask.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(hours=1))
    with patch("trips.tasks.publish_task") as publish:
        recover_stuck_tasks.run()
    assert publish.call_count == 1
    assert publish.call_args.args[0].pk == fresh.pk
    old.refresh_from_db()
    assert old.status == "failed"


def test_running_recovery_uses_lease_not_enqueue_time():
    task = _claim(job().pk)
    AgentTask.objects.filter(pk=task.pk).update(created_at=timezone.now() - timedelta(hours=1))
    with patch("trips.tasks.publish_task") as publish:
        recover_stuck_tasks.run()
    task.refresh_from_db()
    assert task.status == "running"
    publish.assert_not_called()


def test_database_memory_survives_new_agent_instance():
    first = job()
    TripPreferences.objects.create(session=first.session, destination="Paris", origin="London",
                                    duration=3, budget="1000", start_date="2027-01-01", end_date="2027-01-04")
    with patch("trips.tasks.extract_itinerary", return_value=({}, None)) as extract, \
         patch("trips.tasks._invoke_agent", return_value=("Visit Louvre", [], 15)):
        run_agent_task.run(str(first.pk))
    assert extract.call_args.args[2:4] == (1000, "USD")
    followup = job(first.session, "chat", "What did you recommend?")
    messages = conversation(followup)
    text = "\n".join(m.content for m in messages)
    assert "Paris" in text and "Visit Louvre" in text
    assert messages[-1].content.startswith("What did you recommend?")
    fresh_agent = MagicMock()
    fresh_agent.invoke.side_effect = lambda state, config: {
        "messages": state["messages"] + [AIMessage(content="Louvre", usage_metadata={
            "input_tokens": 10, "output_tokens": 2, "total_tokens": 12})]
    }
    with patch("trips.tasks._get_agent", return_value=fresh_agent):
        run_agent_task.run(str(followup.pk))
    sent = fresh_agent.invoke.call_args.args[0]["messages"]
    assert any("Visit Louvre" in m.content for m in sent)


def test_memory_is_bounded_and_scoped():
    task = job()
    for i in range(30):
        Message.objects.create(session=task.session, role="user", content="x" * 5000)
    Message.objects.create(session=Session.objects.create(), role="user", content="PRIVATE OTHER USER")
    messages = conversation(task)
    assert len(messages) == 13
    assert all(len(m.content) <= 4000 for m in messages[:-1])
    assert "PRIVATE" not in str(messages)


def test_usage_counts_only_current_run_and_empty_output_fails():
    history = [AIMessage(content="old", usage_metadata={"input_tokens": 100, "output_tokens": 1, "total_tokens": 101})]
    agent = MagicMock()
    agent.invoke.return_value = {"messages": history + [
        ToolMessage(content="sunny", tool_call_id="1", name="weather"),
        AIMessage(content="New plan", usage_metadata={"input_tokens": 5, "output_tokens": 2, "total_tokens": 7})]}
    with patch("trips.tasks._get_agent", return_value=agent):
        assert _invoke_agent(history, "thread") == ("New plan", ["weather"], 7)
        agent.invoke.return_value = {"messages": history}
        with pytest.raises(ValueError):
            _invoke_agent(history, "thread")


def test_message_task_role_constraint():
    task = job()
    Message.objects.create(session=task.session, task=task, role="user", content="one")
    with pytest.raises(IntegrityError), transaction.atomic():
        Message.objects.create(session=task.session, task=task, role="user", content="duplicate")


@pytest.mark.django_db(transaction=True)
def test_postgres_simultaneous_deliveries_claim_once():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from django.db import connection, connections, close_old_connections
    if connection.vendor != "postgresql":
        pytest.skip("Requires TRIPI_TEST_POSTGRES=1 and PostgreSQL")
    task = job()
    barrier = Barrier(2)
    def claim():
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            claimed = _claim(task.pk)
            return bool(claimed)
        finally:
            connections.close_all()
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: claim(), range(2)))
    assert sorted(outcomes) == [False, True]
    task.refresh_from_db()
    assert task.attempts == 1


@pytest.mark.django_db(transaction=True)
def test_postgres_simultaneous_session_jobs_only_claim_oldest():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from django.db import connection, connections, close_old_connections
    if connection.vendor != "postgresql":
        pytest.skip("Requires TRIPI_TEST_POSTGRES=1 and PostgreSQL")
    first = job()
    second = job(first.session, "refine")
    barrier = Barrier(2)
    def claim(task_id):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            return bool(_claim(task_id))
        finally:
            connections.close_all()
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(claim, [first.pk, second.pk]))
    assert outcomes == [True, False]
