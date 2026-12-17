"""Durable jobs with bounded database conversation replay and fenced commits.

Delivery is at least once. A crash can repeat provider calls, but committed
messages and itinerary versions are unique per logical task.
"""
import json
import logging
import time
from threading import Event
import uuid
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from langchain_core.messages import HumanMessage, AIMessage

from trips.extraction import extract_itinerary, ExtractionError
from trips.models import AgentTask, Session, Message, Itinerary, TripPreferences

logger = logging.getLogger("trips.tasks")
demo_wakeup = Event()
ACTIVE = ["pending", "queued", "running", "retrying"]
WAITING = ["pending", "queued", "retrying"]
_agent = None


def _get_agent():
    global _agent
    if _agent is None:
        from agent.graph import build_agent
        _agent = build_agent(settings.GOOGLE_API_KEY)
    return _agent


def conversation(task):
    """Bound memory while always retaining preferences and the latest plan."""
    messages = []
    prefs = TripPreferences.objects.filter(session_id=task.session_id).values().first()
    latest = Itinerary.objects.filter(session_id=task.session_id).order_by("-version").first()
    if prefs:
        prefs = {k: v for k, v in prefs.items() if k not in ("id", "session_id")}
        messages.append(HumanMessage(content="Saved trip preferences: " + json.dumps(prefs, default=str)))
    if latest:
        messages.append(AIMessage(content="Latest saved itinerary:\n" + latest.content[:40000]))
    history = list(Message.objects.filter(session_id=task.session_id).filter(
        Q(task__isnull=True) | Q(task__status="completed")
    ).order_by("-created_at", "role", "-id")[:12])
    for msg in reversed(history):
        cls = AIMessage if msg.role == "assistant" else HumanMessage
        messages.append(cls(content=msg.content[:4000]))
    instruction = task.prompt
    if task.task_type == "refine":
        instruction += "\nReturn the complete updated itinerary, not just a list of edits."
    elif task.task_type == "chat":
        instruction += "\nAnswer the question. This chat does not replace the saved itinerary."
    messages.append(HumanMessage(content=instruction))
    return messages


def _invoke_agent(messages, thread_id, sources=None):
    result = _get_agent().invoke({"messages": messages}, {
        "configurable": {"thread_id": thread_id}, "recursion_limit": 30,
    })
    output = result.get("messages", [])[len(messages):]
    reply, tools, tokens = "", [], None
    for msg in output:
        if getattr(msg, "type", None) == "ai":
            content = msg.content
            if isinstance(content, list):
                content = "\n".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
            if isinstance(content, str) and content.strip() and not getattr(msg, "tool_calls", None):
                reply = content
            usage = getattr(msg, "usage_metadata", None) or {}
            if usage.get("total_tokens") is not None:
                tokens = (tokens or 0) + usage["total_tokens"]
        elif getattr(msg, "type", None) == "tool" and getattr(msg, "name", None):
            tools.append(msg.name)
            if sources is not None:
                tag = str(msg.content).partition(" ")[0]
                availability = {"[live]": "Live lookup", "[guide]": "Saved guide", "[test]": "Test data"}
                sources.append({"tool": msg.name, "status": availability.get(tag, "Unavailable")})
    if not reply.strip():
        raise ValueError("Empty agent response")
    return reply, tools, tokens


def _session_state(session):
    if AgentTask.objects.filter(session=session, status__in=ACTIVE).exists():
        session.status = "running"
    elif Itinerary.objects.filter(session=session).exists() or AgentTask.objects.filter(session=session, status="completed").exists():
        session.status = "completed"
    else:
        session.status = "failed"
    session.save(update_fields=["status", "last_active"])


def _claim(task_id, legacy_prompt=None):
    ref = AgentTask.objects.filter(pk=task_id).values("session_id").first()
    if ref is None:
        return None
    with transaction.atomic():
        session = Session.objects.select_for_update().get(pk=ref["session_id"])
        task = AgentTask.objects.select_for_update().get(pk=task_id)
        now = timezone.now()
        if task.status not in WAITING or task.available_at > now:
            return None
        # FIFO per session. Beat redelivers tasks that arrived out of order.
        earlier = Q(created_at__lt=task.created_at) | Q(created_at=task.created_at, pk__lt=task.pk)
        others = AgentTask.objects.filter(session=session, status__in=ACTIVE).exclude(pk=task.pk)
        if others.filter(Q(status="running") | earlier).exists():
            return None
        if not task.prompt and legacy_prompt:
            task.prompt = legacy_prompt
        if not task.prompt or task.attempts >= settings.AGENT_MAX_ATTEMPTS:
            task.status = "failed"
            task.error = "Request could not be recovered. Please submit a new request."
            task.completed_at = now
            task.save()
            _session_state(session)
            return None
        task.status = "running"
        task.run_token = uuid.uuid4()
        task.attempts += 1
        task.started_at = now
        task.lease_expires_at = now + timedelta(seconds=settings.AGENT_LEASE_SECONDS)
        task.error = ""
        task.result = None
        task.completed_at = None
        task.save()
        _session_state(session)
        return task


def _finish(task_id, token, reply, tools, tokens, duration, structured=None, extraction_error="", sources=None):
    ref = AgentTask.objects.get(pk=task_id)
    with transaction.atomic():
        session = Session.objects.select_for_update().get(pk=ref.session_id)
        task = AgentTask.objects.select_for_update().get(pk=task_id)
        if task.status != "running" or task.run_token != token or task.lease_expires_at <= timezone.now():
            return False
        Message.objects.create(session=session, task=task, role="user", content=task.prompt)
        Message.objects.create(session=session, task=task, role="assistant", content=reply)
        if task.task_type in ("generate", "refine"):
            version = Itinerary.objects.filter(session=session).order_by("-version").values_list("version", flat=True).first() or 0
            Itinerary.objects.create(session=session, task=task, version=version + 1, content=reply, tool_calls=tools, structured_data=structured)
        task.result = {"session_id": str(session.pk), "itinerary": reply,
                       "sources": sources or [], "structured_data": structured, "extraction_error": extraction_error,
                       "tool_calls": tools, "error": None, "task_type": task.task_type}
        task.status = "completed"
        task.tools_used = tools
        task.tokens_used = tokens
        task.duration_seconds = (task.duration_seconds or 0) + duration
        task.completed_at = timezone.now()
        task.run_token = None
        task.lease_expires_at = None
        task.save()
        _session_state(session)
        return True


def _fail(task_id, token, duration):
    ref = AgentTask.objects.get(pk=task_id)
    with transaction.atomic():
        session = Session.objects.select_for_update().get(pk=ref.session_id)
        task = AgentTask.objects.select_for_update().get(pk=task_id)
        if task.status != "running" or task.run_token != token:
            return False
        retrying = task.attempts < settings.AGENT_MAX_ATTEMPTS
        task.status = "retrying" if retrying else "failed"
        task.error = "" if retrying else "Planning failed after multiple attempts. Please try again."
        task.result = None
        task.run_token = None
        task.lease_expires_at = None
        task.available_at = timezone.now() + timedelta(seconds=5)
        task.completed_at = None if retrying else timezone.now()
        task.duration_seconds = (task.duration_seconds or 0) + duration
        task.save()
        _session_state(session)
        return retrying


@shared_task(bind=True, max_retries=None, time_limit=160, soft_time_limit=145)
def run_agent_task(self, task_id, session_id=None, prompt=None, thread_id=None, task_type=None):
    # Legacy broker arguments are accepted; persisted task/session fields are authoritative.
    task = _claim(task_id, prompt)
    if task is None:
        return
    start = time.monotonic()
    try:
        sources = []
        reply, tools, tokens = _invoke_agent(conversation(task), str(task.session.thread_id), sources)
        structured, extraction_error = None, ""
        if task.task_type != "chat":
            prefs = TripPreferences.objects.filter(session_id=task.session_id).first()
            if prefs and not prefs.budget_amount:
                # Legacy trips keep their original string; parse only unambiguous amounts.
                from trips.serializers import TripBudgetSerializer
                legacy = TripBudgetSerializer(data={"budget": prefs.budget})
                if legacy.is_valid():
                    prefs.budget_amount = legacy.validated_data["budget_amount"]
                    prefs.budget_currency = legacy.validated_data["budget_currency"]
            if prefs and prefs.budget_amount and prefs.budget_currency:
                try:
                    structured, usage = extract_itinerary(reply, prefs.destination, prefs.budget_amount,
                                                          prefs.budget_currency, prefs.duration)
                    if usage is not None:
                        tokens = (tokens or 0) + usage
                except ExtractionError:
                    extraction_error = "Map and cost estimates are unavailable for this itinerary."
            else:
                extraction_error = "This trip has no validated budget. Start a new trip for estimates."
        saved = _finish(task.pk, task.run_token, reply, tools, tokens, time.monotonic() - start,
                        structured, extraction_error, sources)
    except Exception as exc:
        logger.warning("Agent task %s attempt %s failed (%s)", task.pk, task.attempts, type(exc).__name__)
        retrying = _fail(task.pk, task.run_token, time.monotonic() - start)
        if retrying and settings.FREE_DEMO:
            return  # The demo runner honors available_at on its next scan.
        if retrying and not settings.CELERY_TASK_ALWAYS_EAGER:
            raise self.retry(countdown=5)
        if retrying:
            # No beat in local eager mode: perform the bounded retry inline.
            AgentTask.objects.filter(pk=task.pk).update(available_at=timezone.now())
            return run_agent_task.run(str(task.pk))
        _wake_next(task.session_id)
    else:
        if saved:
            _wake_next(task.session_id)


def _wake_next(session_id):
    next_task = AgentTask.objects.filter(session_id=session_id, status__in=WAITING,
                                         available_at__lte=timezone.now()).order_by("created_at", "pk").first()
    if next_task:
        try:
            publish_task(next_task)
        except Exception as exc:
            logger.warning("Next task delivery deferred (%s)", type(exc).__name__)


def publish_task(task):
    """Persisted tasks double as an outbox; recovery re-publishes missed deliveries."""
    if settings.FREE_DEMO:
        transaction.on_commit(demo_wakeup.set)
        return
    result = run_agent_task.delay(task_id=str(task.pk))
    AgentTask.objects.filter(pk=task.pk).update(celery_task_id=result.id, dispatched_at=timezone.now())
    return result


@shared_task
def recover_stuck_tasks():
    return scan_jobs(publish_task)


def scan_jobs(deliver):
    now = timezone.now()
    ids = list(AgentTask.objects.filter(status__in=ACTIVE).order_by("created_at", "pk").values_list("pk", flat=True))
    recovered = 0
    for task_id in ids:
        ref = AgentTask.objects.get(pk=task_id)
        with transaction.atomic():
            session = Session.objects.select_for_update().get(pk=ref.session_id)
            task = AgentTask.objects.select_for_update().get(pk=task_id)
            if task.status == "running" and (task.lease_expires_at is None or task.lease_expires_at <= now):
                task.run_token = None  # Fence off the expired worker before redelivery.
                task.lease_expires_at = None
                task.status = "retrying" if task.attempts < settings.AGENT_MAX_ATTEMPTS and task.prompt else "failed"
                task.available_at = now
                task.completed_at = now if task.status == "failed" else None
                task.error = "Worker stopped before completing the request." if task.status == "failed" else ""
                task.save()
                recovered += 1
            if task.status in WAITING and task.created_at < now - timedelta(seconds=settings.AGENT_QUEUE_TIMEOUT):
                task.status = "failed"
                task.error = "Request timed out waiting for a worker. Please try again."
                task.completed_at = now
                task.save()
                recovered += 1
            _session_state(session)
            ready = (task.status in WAITING and task.available_at <= now and
                     (task.dispatched_at is None or task.dispatched_at < now - timedelta(seconds=60)))
        if ready:
            try:
                deliver(task)
            except Exception as exc:
                logger.warning("Unable to republish task %s (%s)", task.pk, type(exc).__name__)
    return recovered
