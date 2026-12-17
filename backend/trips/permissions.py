"""Authorization for account-owned and capability-protected guest sessions."""
from django.conf import settings
from django.core import signing
from rest_framework.exceptions import NotFound
from rest_framework.permissions import BasePermission

SALT = "tripi.guest-session.v1"

def guest_token(session):
    return signing.dumps({"session": str(session.id)}, salt=SALT)

def can_access(request, session):
    if session.user_id is not None:
        return request.user.is_authenticated and session.user_id == request.user.pk
    try:
        payload = signing.loads(request.headers.get("X-Guest-Token", ""), salt=SALT,
                                max_age=settings.GUEST_TOKEN_MAX_AGE)
        return payload.get("session") == str(session.id)
    except (signing.BadSignature, TypeError, AttributeError):
        return False

def require_access(request, session):
    if not can_access(request, session):
        raise NotFound("Session not found")

class IsOwner(BasePermission):
    def has_object_permission(self, request, view, obj):
        return can_access(request, obj)
