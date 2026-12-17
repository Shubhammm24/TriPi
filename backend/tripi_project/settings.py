"""Django settings for the TriPi backend.

Why each setting exists is documented inline — you should be able to defend
every decision in an interview.
"""

import os
import sys
from datetime import timedelta
from pathlib import Path

from dotenv import load_dotenv
from django.core.exceptions import ImproperlyConfigured
from corsheaders.defaults import default_headers

# Load .env from the project root (one level above backend/)
BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent
load_dotenv(PROJECT_ROOT / ".env")

# ---------------------------------------------------------------------------
# Make agent/, tools/, rag/ importable without installing them as packages.
# They live at the project root, one level above backend/.
# ---------------------------------------------------------------------------
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# ---------------------------------------------------------------------------
# Core
# ---------------------------------------------------------------------------

SECRET_KEY = os.getenv(
    "DJANGO_SECRET_KEY",
    "django-insecure-change-me-before-deploying-to-production",
)

PRODUCTION = os.getenv("DJANGO_ENV", "development").lower() == "production"
# Render generates 256 bits per value. Combine both parts for Django's length check.
if PRODUCTION and os.getenv("DJANGO_SECRET_KEY") and os.getenv("DJANGO_SECRET_SUFFIX"):
    SECRET_KEY += os.environ["DJANGO_SECRET_SUFFIX"]
DEBUG = os.getenv("DJANGO_DEBUG", "False" if PRODUCTION else "True").lower() in ("true", "1", "yes")
if PRODUCTION and DEBUG:
    raise ImproperlyConfigured("DJANGO_DEBUG must be false in production.")

ALLOWED_HOSTS = [h.strip() for h in os.getenv(
    "DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1,[::1]" if DEBUG else ""
).split(",") if h.strip()]
if os.getenv("RENDER_EXTERNAL_HOSTNAME"):
    ALLOWED_HOSTS.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
if not DEBUG:
    if (len(SECRET_KEY) < 50 or len(set(SECRET_KEY)) < 5
            or SECRET_KEY.startswith("django-insecure-") or "change-me" in SECRET_KEY):
        raise ImproperlyConfigured("Production requires a strong DJANGO_SECRET_KEY (50+ characters).")
    if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
        raise ImproperlyConfigured("Production requires explicit DJANGO_ALLOWED_HOSTS.")
SECURE_SSL_REDIRECT = not DEBUG
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SECURE_HSTS_PRELOAD = not DEBUG
SECURE_REFERRER_POLICY = "same-origin"
# Enable only when a trusted proxy strips and sets this header.
if os.getenv("DJANGO_TRUST_PROXY", "false").lower() == "true":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
CSRF_TRUSTED_ORIGINS = [v.strip() for v in os.getenv("DJANGO_CSRF_TRUSTED_ORIGINS", "").split(",") if v.strip()]
DATA_UPLOAD_MAX_MEMORY_SIZE = 131072
GUEST_TOKEN_MAX_AGE = 7 * 86400
API_REQUESTS_PER_MINUTE = int(os.getenv("API_REQUESTS_PER_MINUTE", "180"))
AUTH_REQUESTS_PER_MINUTE = int(os.getenv("AUTH_REQUESTS_PER_MINUTE", "10"))
AI_REQUESTS_PER_DAY = int(os.getenv("AI_REQUESTS_PER_DAY", "30"))
AI_MAX_CONCURRENT = int(os.getenv("AI_MAX_CONCURRENT", "2"))
AI_LEASE_SECONDS = 600


# ---------------------------------------------------------------------------
# Applications
#
# Why separate trips and accounts?
# - trips: domain logic (sessions, itineraries, agent tasks)
# - accounts: authentication concern (users, tokens)
# Single-responsibility makes each app testable and replaceable independently.
# ---------------------------------------------------------------------------

INSTALLED_APPS = [
    # Django built-ins
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",        # needed for admin login
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "rest_framework",
    "corsheaders",
    # Project apps
    "accounts",
    "trips",
]

# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------

MIDDLEWARE = [
    # CorsMiddleware MUST be before CommonMiddleware so it can add
    # Access-Control-Allow-Origin to responses (including error responses).
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "tripi_project.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "tripi_project.wsgi.application"

# ---------------------------------------------------------------------------
# Database — PostgreSQL
#
# Why Postgres over SQLite?
# - JSONField on SQLite is text with no indexing. Postgres has native JSONB
#   with GIN indexes for querying tool_calls, preferences, etc.
# - Row-level locking for concurrent Celery workers writing to the same
#   session's itinerary table.
# - Full-text search for future "search my past trips" feature.
# ---------------------------------------------------------------------------

USE_POSTGRES = (
    os.getenv("USE_POSTGRES", "").lower() in ("true", "1")
    or os.getenv("POSTGRES_HOST") in ("db", "postgres")
)

if USE_POSTGRES:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("POSTGRES_DB", "tripi"),
            "USER": os.getenv("POSTGRES_USER", "tripi"),
            "PASSWORD": os.getenv("POSTGRES_PASSWORD", "tripi_dev"),
            "HOST": os.getenv("POSTGRES_HOST", "localhost"),
            "PORT": os.getenv("POSTGRES_PORT", "5432"),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

# ---------------------------------------------------------------------------
# Custom User Model
#
# Django docs: "If you're starting a new project, set up a custom user model
# even if the default User model is sufficient." Changing later requires
# resetting ALL migrations.
# ---------------------------------------------------------------------------

AUTH_USER_MODEL = "accounts.CustomUser"

# ---------------------------------------------------------------------------
# Password validation
# ---------------------------------------------------------------------------

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# ---------------------------------------------------------------------------
# Internationalization
# ---------------------------------------------------------------------------

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# ---------------------------------------------------------------------------
# Static files
# ---------------------------------------------------------------------------

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

if os.getenv("TRIPI_WEB_ROOT"):
    MIDDLEWARE.insert(MIDDLEWARE.index("django.middleware.security.SecurityMiddleware") + 1,
                      "whitenoise.middleware.WhiteNoiseMiddleware")
    WHITENOISE_ROOT = os.environ["TRIPI_WEB_ROOT"]
    WHITENOISE_INDEX_FILE = "index.html"
    WHITENOISE_MAX_AGE = 0

# ---------------------------------------------------------------------------
# Default auto field
# ---------------------------------------------------------------------------

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------------------
# CORS: allow only configured frontend origins; guest/JWT access uses headers.
# ---------------------------------------------------------------------------

CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOW_CREDENTIALS = False
CORS_ALLOWED_ORIGINS = [v.strip() for v in os.getenv(
    "DJANGO_CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000" if DEBUG else ""
).split(",") if v.strip()]
CORS_ALLOW_HEADERS = (*default_headers, "x-guest-token")

# ---------------------------------------------------------------------------
# Django REST Framework
#
# Why SessionAuthentication alongside JWT?
# - JWTAuthentication for the Next.js frontend (cross-origin Bearer token)
# - SessionAuthentication so the browsable API and Django admin work
# - AllowAny as default permission so unauthenticated requests still work
#   (matching FastAPI's current behaviour; auth is opt-in)
# ---------------------------------------------------------------------------

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.AllowAny",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    # Pagination: list endpoints return {count, next, previous, results}
    # instead of a flat array. Prevents unbounded queries.
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_THROTTLE_CLASSES": ["trips.security.RequestThrottle"],
    "EXCEPTION_HANDLER": "rest_framework.views.exception_handler",
}

# ---------------------------------------------------------------------------
# Simple JWT
# ---------------------------------------------------------------------------

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=2),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# ---------------------------------------------------------------------------
# Celery — Redis as broker and result backend
#
# Why Redis?
# - Lightweight, fast, and the de facto standard for Celery brokers.
# - Also serves as the result backend so TaskStatusView can read results
#   without polling the database.
# - In production you might switch the result backend to django-db for
#   durability, but Redis is fine for dev and most production workloads.
# ---------------------------------------------------------------------------

USE_REDIS = (
    os.getenv("USE_REDIS", "").lower() in ("true", "1")
    or (os.getenv("REDIS_URL", "").startswith("redis://") and "localhost" not in os.getenv("REDIS_URL", ""))
)

if USE_REDIS:
    CELERY_BROKER_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    CELERY_RESULT_BACKEND = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    CELERY_TASK_ALWAYS_EAGER = False
else:
    CELERY_BROKER_URL = "memory://"
    CELERY_RESULT_BACKEND = "cache+memory://"
    CELERY_TASK_ALWAYS_EAGER = True
    CELERY_TASK_EAGER_PROPAGATES = False

CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = "UTC"
CELERY_TASK_ACKS_LATE = True

# ---------------------------------------------------------------------------
# Google API Key — used by agent, tools, and RAG
# ---------------------------------------------------------------------------

GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "")

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "[{asctime}] {levelname} {name} {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "INFO",
    },
    "loggers": {
        "trips": {
            "handlers": ["console"],
            "level": "DEBUG",
            "propagate": False,
        },
        "celery": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}

# Shared admission limits require row-level locking in production.
if not DEBUG and not USE_POSTGRES:
    raise ImproperlyConfigured("Production requires USE_POSTGRES=true for atomic admission limits.")

# Worker hard limit is 160 seconds; claims live longer to fence late results.
AGENT_MAX_ATTEMPTS = 2
AGENT_LEASE_SECONDS = 180
AGENT_QUEUE_TIMEOUT = 900
FREE_DEMO = os.getenv("TRIPI_FREE_DEMO", "false").lower() == "true"
if FREE_DEMO and (USE_REDIS or not GOOGLE_API_KEY.strip()):
    raise ImproperlyConfigured("The demo needs GOOGLE_API_KEY and must run without Redis.")
if not DEBUG and not USE_REDIS and not FREE_DEMO:
    raise ImproperlyConfigured("Production requires USE_REDIS=true and a running worker and beat scheduler.")
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_BEAT_SCHEDULE = {
    "recover-agent-jobs": {"task": "trips.tasks.recover_stuck_tasks", "schedule": 60.0},
}
