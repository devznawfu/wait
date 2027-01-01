"""Checks ISMIS once a minute for everyone and publishes the result as static files.

The checks themselves live in ismis_monitor.py. This file decides what they mean
and writes status.json, log.json and screen.jpg for the website.
"""
import csv
import json
import os
import signal
import subprocess
import sys
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

import ismis_monitor as monitor

INTERVAL = 60                       # seconds. Fixed on purpose, see CLAUDE.md
MATCHES = 2                         # results in a row before the status changes
GAP = timedelta(minutes=3)          # no checks for this long: start counting matches again
BLIND = timedelta(minutes=10)       # no results for this long: ISMIS may have changed meanwhile
MANILA = timezone(timedelta(hours=8))
PUBLIC = Path(os.environ.get("PUBLIC_DIR", "/data/status"))
AUDIT = Path(os.environ.get("AUDIT_DIR", "/data/audit")) / "ismis_audit.csv"   # never served
SHOT = [sys.executable, str(Path(__file__).with_name("screenshot.py"))]
SHOT_LIMIT = 50                     # seconds
STAGES = {"dns", "tcp", "tls", "http", "content"}


def number(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def public_detail(row):
    """One of our own short messages. Raw errors can hold addresses, so they stay in the audit."""
    if row["status"] == "OFFLINE":
        return "our own internet is down"
    code, stage, raw = number(row.get("http_code")), row["stage"], row["detail"].lower()
    if row["status"] == "UP":
        return f"HTTP {code or 200}"
    if stage == "content":
        return "sent us to another site" if "redirected" in raw else "error page"
    if code:
        return f"HTTP {code}"
    if "timed out" in raw or "timeout" in raw:
        return "timed out"
    if "refused" in raw:
        return "connection refused"
    return {"dns": "could not find the server", "tcp": "could not connect",
            "tls": "secure connection failed", "http": "no proper reply"}.get(stage, "check failed")


class History:
    """Turns raw results, oldest first, into what the website shows."""

    def __init__(self):
        self.rows = deque(maxlen=60)
        self.results = deque()      # (time, was it up) for the last week
        self.outages = deque(maxlen=50)
        self.current = "UNKNOWN"
        self.since = self.last = None
        self.known = None           # last confirmed (status, since)
        self.streak = (None, None, 0)
        self.last_result = self.last_down = None

    def add(self, row):
        when = datetime.fromisoformat(row["time"]).replace(tzinfo=MANILA)
        result = row["status"]
        if result not in ("UP", "DOWN", "OFFLINE"):
            raise ValueError("unknown status")
        if self.last is None or when - self.last > GAP:
            self.lose_track(when)
        self.last = when
        self.rows.append(row)
        if result == "OFFLINE":
            if self.current != "UNKNOWN":
                self.lose_track(when)
            self.streak = (None, None, 0)
            return

        if self.known and when - self.last_result > BLIND:
            if self.known[0] == "DOWN":
                self.outages[0]["end"] = self.last_down
            self.known = None
        self.last_result = when
        if result == "DOWN":
            self.last_down = when
        self.results.append((when, result == "UP"))
        while when - self.results[0][0] > timedelta(days=7):
            self.results.popleft()

        same, first, count = self.streak
        self.streak = (result, first, count + 1) if same == result else (result, when, 1)
        if self.streak[2] >= MATCHES:
            self.confirm(result, self.streak[1])

    def lose_track(self, when):
        self.current, self.since, self.streak = "UNKNOWN", when, (None, None, 0)

    def confirm(self, result, first):
        if not self.known or self.known[0] != result:
            if result == "DOWN":
                self.outages.appendleft({"start": first, "end": None})
            elif self.known:
                self.outages[0]["end"] = first
            self.known = (result, first)
        self.current, self.since = self.known

    def uptime(self, days):
        recent = [up for when, up in self.results if self.last - when <= timedelta(days=days)]
        return round(sum(recent) / len(recent), 4) if recent else None

    def status(self, screenshot_at=None):
        if not self.rows:
            return None
        row = self.rows[-1]
        iso = lambda when: when and when.isoformat(timespec="seconds")
        return {
            "status": self.current,
            "since": iso(self.since),
            "checkedAt": iso(self.last),
            # set only when the newest check says ISMIS itself failed
            "stage": row["stage"] if row["status"] == "DOWN" and row["stage"] in STAGES else None,
            "detail": public_detail(row),
            "responseMs": number(row.get("http_ms")),
            "screenshotAt": iso(screenshot_at),
            "uptime": {"day": self.uptime(1), "week": self.uptime(7)},
            "outages": [{"start": iso(o["start"]), "end": iso(o["end"])} for o in self.outages],
        }

    def log(self):
        return [{
            "time": datetime.fromisoformat(row["time"]).isoformat(sep=" ", timespec="seconds"),
            "status": row["status"],
            "stage": row["stage"] if row["status"] == "DOWN" and row["stage"] in STAGES else "",
            "detail": public_detail(row),
            **{f"{k}_ms": number(row.get(f"{k}_ms")) for k in ("dns", "tcp", "tls", "http")},
        } for row in self.rows]


def load():
    """Rebuild the history from the audit file, skipping lines a crash left half-written."""
    history = History()
    if not AUDIT.exists():
        return history
    with AUDIT.open("rb+") as f:
        if f.seek(0, os.SEEK_END):
            f.seek(-1, os.SEEK_END)
            if f.read(1) != b"\n":
                f.write(b"\r\n")
    with AUDIT.open(newline="", encoding="utf-8-sig", errors="replace") as f:
        for row in csv.DictReader(f):
            try:
                history.add(row)
            except (ValueError, TypeError, KeyError, AttributeError):
                pass
    return history


def write(name, data):
    """Visitors must never download half a file, so swap the finished one into place."""
    temp = PUBLIC / f".{name}.tmp"
    temp.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    os.replace(temp, PUBLIC / name)


publishing = threading.Lock()


def publish(history):
    with publishing:
        status = history.status(taken_at())
        if status:
            write("log.json", history.log())
            write("status.json", status)


def taken_at():
    try:
        return datetime.fromtimestamp((PUBLIC / "screen.jpg").stat().st_mtime, MANILA)
    except OSError:
        return None


def check():
    row = monitor.check()
    row["time"] = datetime.now(MANILA).replace(tzinfo=None).isoformat(sep=" ", timespec="seconds")
    return row


def screenshot():
    """Run the browser on its own, so whatever goes wrong there cannot hurt the checks."""
    try:
        process = subprocess.Popen([*SHOT, monitor.URL, str(PUBLIC / "screen.jpg")],
                                   start_new_session=True)
    except OSError as e:
        print(f"  screenshot failed: {e}", flush=True)
        return False
    try:
        code = process.wait(SHOT_LIMIT)
    except subprocess.TimeoutExpired:
        code = "took too long"
        if hasattr(os, "killpg"):
            os.killpg(process.pid, signal.SIGKILL)      # the browser's own processes too
        else:
            process.kill()
        process.wait()
    if code:
        print(f"  screenshot failed: {code}", flush=True)
    return code == 0


def main():
    AUDIT.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    monitor.AUDIT = AUDIT
    monitor.URL = os.environ.get("ISMIS_URL") or monitor.URL     # a fake server, for testing
    history = load()
    publish(history)
    if history.last:        # restarting over and over must not mean checking over and over
        age = (datetime.now(MANILA) - history.last).total_seconds()
        time.sleep(min(INTERVAL, max(0, INTERVAL - age)))

    camera = None

    def take():
        if screenshot():
            try:
                publish(history)
            except OSError as e:
                print(f"  not published: {e}", flush=True)

    while True:
        started = time.monotonic()
        row = check()
        monitor.show(row)
        monitor.save(row)
        try:
            with publishing:
                history.add(row)
            publish(history)
        except OSError as e:
            print(f"  not published: {e}", flush=True)
        if history.current == row["status"] == "UP" and not (camera and camera.is_alive()):
            camera = threading.Thread(target=take, daemon=True)
            camera.start()
        time.sleep(max(1, INTERVAL - (time.monotonic() - started)))


if __name__ == "__main__":
    main()
