"""Security regressions: no external APIs or production database writes."""
import time
import uuid
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from trips.models import AgentTask, Session, AILease
from trips.permissions import guest_token

pytestmark = pytest.mark.django_db


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def dispatch():
    with patch("trips.views.run_agent_task.delay", return_value=MagicMock(id="queued")) as mock:
        yield mock


def new_chat(client):
    return client.post("/api/chat", {"message": "Plan a trip"}, format="json")


@pytest.mark.parametrize("endpoint,field", [("chat", "message"), ("refine", "feedback")])
def test_owned_session_rejects_anonymous_and_other_user(client, dispatch, endpoint, field):
    user = get_user_model().objects.create_user(username="owner")
    other = get_user_model().objects.create_user(username="other")
    session = Session.objects.create(user=user)
    for actor in [None, other]:
        client.force_authenticate(actor)
        response = client.post(f"/api/{endpoint}", {"session_id": str(session.pk), field: "Change day 1"}, format="json")
        assert response.status_code == 404
    dispatch.assert_not_called()
    client.force_authenticate(user)
    response = client.post(f"/api/{endpoint}", {"session_id": str(session.pk), field: "Change day 1"}, format="json")
    assert response.status_code == 202


def test_guest_creation_poll_and_refine(client, dispatch):
    response = new_chat(client)
    assert response.status_code == 202
    sid, tid, token = (response.data[key] for key in ["session_id", "task_id", "guest_token"])
    assert token
    url = f"/api/tasks/{tid}/"
    assert client.get(url).status_code == 404
    assert client.get(url, HTTP_X_GUEST_TOKEN=token + "invalid").status_code == 404
    assert client.get(url, HTTP_X_GUEST_TOKEN=guest_token(Session.objects.create())).status_code == 404
    assert client.get(url, HTTP_X_GUEST_TOKEN=token).status_code == 200
    AgentTask.objects.filter(pk=tid).update(status="completed")
    response = client.post("/api/refine", {"session_id": sid, "feedback": "Add a museum"},
                           format="json", HTTP_X_GUEST_TOKEN=token)
    assert response.status_code == 202


def test_expired_guest_and_legacy_sessions_fail_closed(client):
    session = Session.objects.create()
    task = AgentTask.objects.create(session=session)
    with patch("django.core.signing.time.time", return_value=time.time() - 8 * 86400):
        token = guest_token(session)
    assert client.get(f"/api/tasks/{task.pk}/", HTTP_X_GUEST_TOKEN=token).status_code == 404
    assert client.get(f"/api/tasks/{task.pk}/").status_code == 404


def test_owned_task_rejects_guest_token_and_wrong_user(client):
    owner = get_user_model().objects.create_user(username="owner")
    session = Session.objects.create(user=owner)
    task = AgentTask.objects.create(session=session)
    url = f"/api/tasks/{task.pk}/"
    assert client.get(url, HTTP_X_GUEST_TOKEN=guest_token(session)).status_code == 404
    client.force_authenticate(get_user_model().objects.create_user(username="other"))
    assert client.get(url).status_code == 404
    client.force_authenticate(owner)
    assert client.get(url).status_code == 200


def test_chat_cannot_choose_session_id(client, dispatch):
    sid = str(uuid.uuid4())
    assert client.post("/api/chat", {"session_id": sid, "message": "hello"}, format="json").status_code == 404
    assert not Session.objects.filter(pk=sid).exists()
    dispatch.assert_not_called()


@override_settings(AI_REQUESTS_PER_DAY=1)
def test_daily_quota_shared_by_new_guest_sessions(client, dispatch):
    first = new_chat(client)
    AgentTask.objects.filter(pk=first.data["task_id"]).update(status="completed")
    second = new_chat(client)
    assert second.status_code == 429
    assert int(second["Retry-After"]) > 0
    assert dispatch.call_count == 1


@override_settings(AI_MAX_CONCURRENT=1)
def test_active_limit_releases_after_completion(client, dispatch):
    first = new_chat(client)
    # A queued job must still count even if its initial lease time has elapsed.
    AILease.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    assert new_chat(client).status_code == 429
    AgentTask.objects.filter(pk=first.data["task_id"]).update(status="completed")
    assert new_chat(client).status_code == 202


@override_settings(AI_REQUESTS_PER_DAY=1)
def test_account_quota_survives_ip_change(client, dispatch):
    client.force_authenticate(get_user_model().objects.create_user(username="owner"))
    first = new_chat(client)
    AgentTask.objects.filter(pk=first.data["task_id"]).update(status="completed")
    assert client.post("/api/chat", {"message": "again"}, format="json", REMOTE_ADDR="192.0.2.2").status_code == 429


@override_settings(AUTH_REQUESTS_PER_MINUTE=1)
def test_auth_rate_limit_cannot_be_bypassed_with_forwarded_header(client):
    assert client.post("/api/auth/token/", {}, format="json").status_code == 400
    assert client.post("/api/auth/token/", {}, format="json", HTTP_X_FORWARDED_FOR="192.0.2.5").status_code == 429


def test_weak_password_rejected(client):
    response = client.post("/api/auth/register/", {
        "username": "traveller", "password": "123456789", "email": "test@example.com"
    }, format="json")
    assert response.status_code == 400
    assert "password" in response.data
    assert not get_user_model().objects.filter(username="traveller").exists()


def test_input_limits_reject_before_dispatch_and_release_lease(client, dispatch):
    assert client.post("/api/chat", {"message": "x" * 4001}, format="json").status_code == 400
    assert AILease.objects.count() == 0
    dispatch.assert_not_called()


@override_settings(AI_REQUESTS_PER_DAY=1)
def test_extraction_uses_ai_quota_and_releases_sync_lease(client):
    with patch("trips.extraction.ChatGoogleGenerativeAI") as llm:
        llm.return_value.invoke.return_value.content = '{"places": [], "budget_summary": {}}'
        payload = {"itinerary": "A trip", "destination": "Paris", "budget": "$500"}
        assert client.post("/api/extract-places", payload, format="json").status_code == 502
        assert AILease.objects.count() == 0
        assert client.post("/api/extract-places", payload, format="json").status_code == 429
        assert llm.return_value.invoke.call_count == 1


def test_cors_rejects_unknown_origin(client):
    response = client.options("/api/chat", HTTP_ORIGIN="https://attacker.example",
                              HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST")
    assert "Access-Control-Allow-Origin" not in response


def test_guest_header_allowed_for_local_frontend(client):
    response = client.options("/api/chat", HTTP_ORIGIN="http://localhost:3000",
                              HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
                              HTTP_ACCESS_CONTROL_REQUEST_HEADERS="x-guest-token,content-type")
    assert response["Access-Control-Allow-Origin"] == "http://localhost:3000"
    assert "x-guest-token" in response["Access-Control-Allow-Headers"]


@override_settings(AI_MAX_CONCURRENT=1)
def test_broker_failure_keeps_durable_job_and_active_slot(client, dispatch):
    from kombu.exceptions import OperationalError
    dispatch.side_effect = OperationalError("private broker details")
    response = new_chat(client)
    assert response.status_code == 202
    assert "private broker" not in str(response.data)
    task = AgentTask.objects.get()
    assert task.status == "queued"
    assert task.prompt == "Plan a trip"
    dispatch.side_effect = None
    assert new_chat(client).status_code == 429


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
def test_retry_keeps_active_admission_slot():
    from celery.exceptions import Retry
    from trips.tasks import run_agent_task
    session = Session.objects.create()
    task = AgentTask.objects.create(session=session)
    with patch("trips.tasks._invoke_agent", side_effect=RuntimeError("provider unavailable")), \
         patch.object(run_agent_task, "retry", side_effect=Retry()):
        with pytest.raises(Retry):
            run_agent_task.run(str(task.pk), str(session.pk), "hello", str(session.thread_id), "chat")
    task.refresh_from_db()
    assert task.status == "retrying"


@pytest.mark.parametrize("overrides,expected", [
    ({"DJANGO_DEBUG": "true"}, "DJANGO_DEBUG must be false"),
    ({"DJANGO_SECRET_KEY": "short"}, "strong DJANGO_SECRET_KEY"),
    ({"DJANGO_ALLOWED_HOSTS": "*"}, "explicit DJANGO_ALLOWED_HOSTS"),
    ({"USE_POSTGRES": "false", "POSTGRES_HOST": "localhost"}, "requires USE_POSTGRES"),
])
def test_production_configuration_fails_closed(overrides, expected):
    import os
    import secrets
    import subprocess
    import sys
    from pathlib import Path
    root = Path(__file__).resolve().parents[2]
    env = dict(os.environ, DJANGO_ENV="production", DJANGO_DEBUG="false",
               DJANGO_SECRET_KEY=secrets.token_urlsafe(64),
               DJANGO_ALLOWED_HOSTS="tripi.example.com", USE_POSTGRES="true")
    env.update(overrides)
    result = subprocess.run([sys.executable, "-c",
                             "import sys; sys.path.insert(0, 'backend'); import tripi_project.settings"],
                            cwd=root, env=env, capture_output=True, text=True)
    assert result.returncode != 0
    assert expected in result.stderr
