"""Command-line entry point for the research worker."""

import signal
from time import sleep

from .observability import log_event, setup
from .research.worker import ResearchWorker


if __name__ == "__main__":
    setup()
    worker = ResearchWorker()
    running = True

    def shutdown(*_):
        global running
        running = False

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    while running:
        try:
            if not worker.tick():
                sleep(0.25)
        except Exception as error:
            log_event("worker", "queue_error", error_type=type(error).__name__)
            sleep(1)
