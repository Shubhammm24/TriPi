"""Run one queue consumer alongside the single free demo web worker."""

import threading


def _consume():
    from django.db import close_old_connections
    from trips.tasks import demo_wakeup, run_agent_task, scan_jobs
    import logging

    while True:
        demo_wakeup.clear()
        try:
            scan_jobs(lambda task: run_agent_task.run(str(task.pk)))
        except Exception as exc:
            logging.warning("Demo queue scan failed (%s)", type(exc).__name__)
        finally:
            close_old_connections()
        demo_wakeup.wait(timeout=10)


def post_worker_init(worker):
    from django.conf import settings

    if not settings.FREE_DEMO:
        raise RuntimeError("This Gunicorn config requires TRIPI_FREE_DEMO=true")
    threading.Thread(target=_consume, name="demo-planner", daemon=True).start()
