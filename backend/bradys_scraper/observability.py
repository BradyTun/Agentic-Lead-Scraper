import json
import logging
import os
from contextlib import nullcontext

try:
    from opentelemetry import trace
except ImportError:
    trace = None


class UninstrumentedTracer:
    def start_as_current_span(self, *_args, **_options):
        return nullcontext()


logger = logging.getLogger("bradys_scraper")
tracer = trace.get_tracer("bradys_scraper") if trace else UninstrumentedTracer()


def setup():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    if trace and os.getenv("BRADYS_SCRAPER_TRACE_CONSOLE") == "1":
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import ConsoleSpanExporter, SimpleSpanProcessor
        provider = TracerProvider()
        provider.add_span_processor(SimpleSpanProcessor(ConsoleSpanExporter()))
        trace.set_tracer_provider(provider)


def log_event(run_id: str, operation: str, **attributes):
    logger.info(json.dumps({"run_id": run_id, "operation": operation, **attributes}, separators=(",", ":")))
