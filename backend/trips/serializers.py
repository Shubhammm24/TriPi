"""DRF serializers for the trips app.

These replace the Pydantic BaseModel schemas from the FastAPI main.py.

Why DRF serializers instead of keeping Pydantic?
- DRF serializers integrate with Django's ORM: calling .save() on a
  ModelSerializer creates or updates the corresponding model instance.
- They plug into DRF's content negotiation, validation errors, and
  browsable API.
- The Pydantic models in agent/state.py remain untouched — they serve the
  agent's internal state, not the HTTP API.
"""

import re
from decimal import Decimal
from datetime import date
from rest_framework import serializers
from trips.models import AgentTask, Itinerary, Message, Session, TripPreferences

CURRENCIES = ("USD", "INR", "EUR", "GBP", "JPY", "CAD", "AUD", "SGD", "AED", "CHF", "THB", "NZD")
SYMBOLS = {"$": "USD", "\u20b9": "INR", "\u20ac": "EUR", "\u00a3": "GBP", "\u00a5": "JPY"}


class TripBudgetSerializer(serializers.Serializer):
    budget = serializers.CharField(max_length=100)
    budget_currency = serializers.ChoiceField(choices=CURRENCIES, required=False)

    def validate(self, attrs):
        raw = attrs["budget"].strip().upper()
        code = attrs.get("budget_currency")
        prefix = raw[:1] if raw[:1] in SYMBOLS else raw[:3] if raw[:3] in CURRENCIES else ""
        if prefix:
            parsed = SYMBOLS.get(prefix, prefix)
            if code and parsed != code:
                raise serializers.ValidationError({"budget_currency": "Currency conflicts with the budget."})
            code, raw = parsed, raw[len(prefix):].strip()
        if not re.fullmatch(r"(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]{1,2})?", raw):
            raise serializers.ValidationError({"budget": "Enter a positive amount with up to two decimal places."})
        amount = Decimal(raw.replace(",", ""))
        if not 0 < amount < 10**10 or (code == "JPY" and amount != int(amount)):
            raise serializers.ValidationError({"budget": "Amount is outside the supported range or precision."})
        attrs.update(budget_amount=amount, budget_currency=code or "USD")
        return attrs



# ---------------------------------------------------------------------------
# Request serializers — validate incoming POST bodies
# ---------------------------------------------------------------------------


class GenerateRequestSerializer(TripBudgetSerializer):
    """Validates POST /api/generate — identical fields to the old GenerateRequest."""

    duration = serializers.IntegerField(min_value=1, max_value=30, required=False)
    start_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    end_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    origin = serializers.CharField(max_length=200)
    destination = serializers.CharField(max_length=200)
    purpose = serializers.CharField(default="Leisure", max_length=50)
    interests = serializers.ListField(child=serializers.CharField(max_length=100), default=list, max_length=20)
    dietary_preferences = serializers.ListField(
        child=serializers.CharField(max_length=100), default=list, max_length=20
    )
    mobility_requirements = serializers.CharField(
        required=False, default="", allow_blank=True, max_length=200
    )
    accommodation_type = serializers.CharField(
        required=False, default="", allow_blank=True, max_length=100
    )
    walking_tolerance = serializers.CharField(
        required=False, default="", allow_blank=True, max_length=50
    )
    hidden_gems_preference = serializers.BooleanField(default=False)
    cuisine_preferences = serializers.ListField(
        child=serializers.CharField(max_length=100), default=list, max_length=20
    )
    amenities = serializers.ListField(child=serializers.CharField(max_length=100), default=list, max_length=20)


    def validate(self, attrs):
        attrs = super().validate(attrs)
        start, end = attrs["start_date"], attrs["end_date"]
        if start < date.today():
            raise serializers.ValidationError({"start_date": "Choose today or a future date."})
        if end < start:
            raise serializers.ValidationError({"end_date": "End date must be on or after the start date."})
        days = max(1, (end - start).days)
        if days > 30 or attrs.get("duration", days) != days:
            raise serializers.ValidationError({"duration": "Dates must match the duration and span at most 30 days."})
        attrs["duration"] = days
        return attrs


class RefineRequestSerializer(serializers.Serializer):
    """Validates POST /api/refine."""

    session_id = serializers.UUIDField()
    feedback = serializers.CharField(max_length=4000)


class ChatRequestSerializer(serializers.Serializer):
    """Validates POST /api/chat."""

    session_id = serializers.UUIDField(required=False, allow_null=True)
    message = serializers.CharField(max_length=4000)


class ExtractRequestSerializer(TripBudgetSerializer):
    """Validates POST /api/extract-places."""

    itinerary = serializers.CharField(max_length=40000)
    destination = serializers.CharField(max_length=200)
    duration = serializers.IntegerField(min_value=1, max_value=30, default=30)


# ---------------------------------------------------------------------------
# Response serializers — shape outgoing JSON
# ---------------------------------------------------------------------------


class TaskCreatedSerializer(serializers.Serializer):
    """Response for generate/refine/chat — returns IDs for polling."""

    guest_token = serializers.CharField(required=False, allow_null=True)
    session_id = serializers.UUIDField()
    task_id = serializers.UUIDField()
    status = serializers.CharField(default="pending")


class ItineraryResponseSerializer(serializers.Serializer):
    """The final itinerary payload — same shape as the old FastAPI response.

    This is what TaskStatusView returns inside result when status=completed.
    """

    sources = serializers.JSONField(required=False)
    structured_data = serializers.JSONField(required=False, allow_null=True)
    extraction_error = serializers.CharField(required=False, allow_blank=True)
    task_type = serializers.CharField(required=False)
    session_id = serializers.UUIDField()
    itinerary = serializers.CharField()
    tool_calls = serializers.ListField(child=serializers.CharField(), default=list)
    error = serializers.CharField(default=None, allow_null=True, allow_blank=True)


class TaskStatusSerializer(serializers.Serializer):
    """Response for GET /api/tasks/<id>/ — polling endpoint."""

    task_id = serializers.UUIDField()
    status = serializers.CharField()
    result = ItineraryResponseSerializer(allow_null=True)
    error = serializers.CharField(default="", allow_blank=True)


# ---------------------------------------------------------------------------
# Model serializers — for history/listing endpoints
# ---------------------------------------------------------------------------


class SessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Session
        fields = ["id", "thread_id", "status", "created_at", "last_active"]


class TripPreferencesSerializer(serializers.ModelSerializer):
    class Meta:
        model = TripPreferences
        exclude = ["session"]


class ItinerarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Itinerary
        fields = ["id", "version", "content", "structured_data", "tool_calls", "created_at"]


class MessageSerializer(serializers.ModelSerializer):
    """Serializer for conversation turns."""

    class Meta:
        model = Message
        fields = ["id", "role", "content", "created_at"]
        read_only_fields = ["id", "created_at"]


class SessionDetailSerializer(serializers.ModelSerializer):
    """Session with nested preferences, itineraries, and messages — for detail views."""

    preferences = TripPreferencesSerializer(read_only=True)
    itineraries = ItinerarySerializer(many=True, read_only=True)
    messages = MessageSerializer(many=True, read_only=True)

    class Meta:
        model = Session
        fields = [
            "id", "thread_id", "status", "created_at", "last_active",
            "preferences", "itineraries", "messages",
        ]
