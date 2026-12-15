from concurrent.futures import Future
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from threading import Thread

import httpx

from bradys_scraper import settings


class ToolError(Exception):
    def __init__(self, code: str, message: str, retry_after: float = 0):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after


def retry_seconds(value: str) -> float:
    try:
        return max(1, min(float(value), 300))
    except ValueError:
        try:
            remaining = (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()
            return max(1, min(remaining, 300))
        except (TypeError, ValueError):
            return 2


def checked_json(call, timeout: float, service: str):
    if timeout <= 0:
        raise ToolError("deadline", "The request did not fit the remaining time.")
    try:
        window = min(settings.PROVIDER_TIMEOUT, timeout)
        response_future = Future()

        def transport():
            try:
                response_future.set_result(call(timeout=window))
            except Exception as error:
                response_future.set_exception(error)

        # A socket read timeout alone allows a slow response to exceed the action deadline.
        Thread(target=transport, name="bradys-scraper-provider-request", daemon=True).start()
        response = response_future.result(timeout=window)
    except (httpx.TimeoutException, TimeoutError) as exc:
        raise ToolError("timeout", f"{service} timed out.") from exc
    except httpx.RequestError as exc:
        raise ToolError("network", f"{service} could not be reached.") from exc
    if response.status_code == 429:
        retry = retry_seconds(response.headers.get("Retry-After", "2"))
        raise ToolError("rate_limit", f"{service} is rate limiting requests.", retry)
    if response.status_code >= 500:
        raise ToolError("unavailable", f"{service} is temporarily unavailable.", 2)
    if response.status_code >= 400:
        raise ToolError("rejected", f"{service} rejected the request.")
    try:
        data = response.json()
    except ValueError as exc:
        raise ToolError("invalid_response", f"{service} returned invalid JSON.") from exc
    if not isinstance(data, dict):
        raise ToolError("invalid_response", f"{service} returned an unexpected response.")
    return data
