import hashlib
import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)


class ESPN:
    base = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"

    def __init__(self):
        self.client = httpx.Client(timeout=20)
        self.last = 0

    def url(self, key):
        if key == "injuries":
            return self.base + key
        if key.startswith("roster-"):
            return self.base + "teams/" + key[7:] + "/roster"
        if key.startswith("preview-"):
            return self.base + "summary?event=" + key[8:]
        return self.base + (
            "summary?event=" + key[1:]
            if key.startswith("g")
            else "scoreboard?dates=" + key
        )

    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(min=2),
        retry=retry_if_exception_type((httpx.TransportError, TimeoutError)),
        reraise=True,
    )
    def fetch(self, key):
        time.sleep(max(0, self.last + 1 - time.monotonic()))
        self.last = time.monotonic()
        r = self.client.get(self.url(key))
        if r.status_code >= 500:
            raise TimeoutError(str(r.status_code))
        r.raise_for_status()
        return r.json()


def dates(start, end):
    while start <= end:
        yield start.strftime("%Y%m%d")
        start += timedelta(days=1)


def capture(feed, key, refresh=False):
    folder = Path("data/raw") / key
    folder.mkdir(parents=True, exist_ok=True)
    old = sorted(folder.glob("*.json"))
    if old and not refresh:
        return old[-1]
    payload = feed.fetch(key)
    raw = json.dumps(
        {"url": feed.url(key), "at": datetime.now(UTC).isoformat(), "payload": payload},
        ensure_ascii=False,
    ).encode()
    path = folder / (
        str(time.time_ns()) + "-" + hashlib.sha256(raw).hexdigest() + ".json"
    )
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(raw)
    tmp.replace(path)
    return path
