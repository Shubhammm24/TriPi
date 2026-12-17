"""Test-only Django settings that override the database to SQLite.

Why a separate test settings file?
- Production/dev uses PostgreSQL (JSONB indexes, row-level locking).
- Tests need to run without Docker/Postgres (CI environments, offline dev).
- SQLite is in-memory, fast, and requires zero setup.
- pytest-django creates/destroys the test DB automatically.

Usage:
    py -3 -m pytest --ds=tripi_project.test_settings -v
"""

from tripi_project.settings import *  # noqa: F401,F403

ALLOWED_HOSTS = ["testserver", "localhost", "127.0.0.1"]

# Override database to SQLite in-memory for tests
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

# Opt-in PostgreSQL integration tests use a separate test database, never the
# application's live database. The test role needs CREATEDB permission.
if os.getenv("TRIPI_TEST_POSTGRES") == "1":
    DATABASES = {"default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "postgres",
        "USER": os.getenv("POSTGRES_USER", "tripi"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", "tripi_dev"),
        "HOST": os.getenv("POSTGRES_HOST", "localhost"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
        "TEST": {"NAME": "test_tripi_jobs"},
    }}

# Speed up password hashing in tests (don't need security, need speed)
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

# Disable Celery task execution in tests — tasks run synchronously
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
