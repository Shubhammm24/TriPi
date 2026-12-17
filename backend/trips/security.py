"""Shared DB admission limits. PostgreSQL row locks serialize production requests.

Forwarded IP headers are deliberately ignored. Preserve REMOTE_ADDR at ingress
or additionally enforce per-client limits there; never trust arbitrary XFF.
"""
from datetime import timedelta
from functools import wraps
import hashlib
from kombu.exceptions import OperationalError as BrokerError

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import Throttled, APIException
from rest_framework.throttling import BaseThrottle

from trips.models import AdmissionBucket, AILease


class QueueUnavailable(APIException):
    status_code = 503
    default_detail = "Planning is temporarily unavailable. Please try again later."


def identities(request):
    ip = request.META.get("REMOTE_ADDR", "unknown")
    keys = ["ip:" + hashlib.sha256(ip.encode()).hexdigest()]
    if request.user.is_authenticated:
        keys.append(f"user:{request.user.pk}")
    return sorted(keys)


def consume(key, limit, seconds):
    now = timezone.now()
    bucket, created = AdmissionBucket.objects.get_or_create(key=key)
    bucket = AdmissionBucket.objects.select_for_update().get(pk=bucket.pk)
    if created or bucket.reset_at <= now:
        bucket.count = 0
        bucket.reset_at = now + timedelta(seconds=seconds)
    if bucket.count >= limit:
        raise Throttled(wait=max(1, int((bucket.reset_at - now).total_seconds())))
    bucket.count += 1
    bucket.save(update_fields=["count", "reset_at"])


class RequestThrottle(BaseThrottle):
    def allow_request(self, request, view):
        auth = request.path.startswith("/api/auth/")
        limit = settings.AUTH_REQUESTS_PER_MINUTE if auth else settings.API_REQUESTS_PER_MINUTE
        with transaction.atomic():
            for identity in identities(request):
                consume(f"{'auth' if auth else 'api'}:{identity}", limit, 60)
        return True


def limited_ai(method):
    @wraps(method)
    def wrapped(self, request, *args, **kwargs):
        keys = identities(request)
        with transaction.atomic():
            for key in keys:
                consume(f"ai:{key}", settings.AI_REQUESTS_PER_DAY, 86400)
                active = AILease.objects.filter(identity=key).filter(
                    Q(task__isnull=True, expires_at__gt=timezone.now())
                    | Q(task__status__in=["pending", "queued", "running", "retrying"])
                ).count()
                if active >= settings.AI_MAX_CONCURRENT:
                    raise Throttled(wait=30, detail="Too many active AI requests. Please wait.")
            leases = [AILease.objects.create(
                identity=key, expires_at=timezone.now() + timedelta(seconds=settings.AI_LEASE_SECONDS)
            ) for key in keys]
        request.ai_leases = [lease.pk for lease in leases]
        try:
            return method(self, request, *args, **kwargs)
        except (ConnectionError, OSError, BrokerError):
            # Broker connection failures must not permanently consume active slots.
            from trips.models import AgentTask
            AgentTask.objects.filter(ailease__pk__in=request.ai_leases, status="pending").update(
                status="failed", error="Unable to queue request", completed_at=timezone.now()
            )
            raise QueueUnavailable()
        finally:
            AILease.objects.filter(pk__in=request.ai_leases, task__isnull=True).delete()
    return wrapped


def attach_admission(request, task):
    AILease.objects.filter(pk__in=request.ai_leases).update(task=task)
