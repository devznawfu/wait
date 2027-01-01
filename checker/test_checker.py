"""python -m unittest discover -s checker    (never contacts ISMIS)"""
import json
import tempfile
import threading
import unittest
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

import checker
from checker import History, public_detail

START = datetime(2027, 1, 1, 8, 0, 0)


def row(minute, status, stage="", detail="", **extra):
    when = (START + timedelta(minutes=minute)).isoformat(sep=" ", timespec="seconds")
    if status == "DOWN":
        stage = stage or "http"
    return {"time": when, "status": status, "stage": stage, "detail": detail, **extra}


def history(pattern, start=0):
    """U = up, D = down, O = our internet is down, - = no check that minute"""
    h = History()
    for i, c in enumerate(pattern):
        if c != "-":
            h.add(row(start + i, {"U": "UP", "D": "DOWN", "O": "OFFLINE"}[c]))
    return h


def at(minute):
    return (START + timedelta(minutes=minute)).isoformat() + "+08:00"


class Status(unittest.TestCase):
    def test_needs_two_matching_results(self):
        self.assertEqual(history("U").status()["status"], "UNKNOWN")
        self.assertEqual(history("UU").status()["status"], "UP")
        self.assertEqual(history("UUD").status()["status"], "UP")
        self.assertEqual(history("UUDU").status()["status"], "UP")
        self.assertEqual(history("UUDD").status()["status"], "DOWN")

    def test_since_is_the_first_matching_result(self):
        self.assertEqual(history("UUUDD").status()["since"], at(3))

    def test_one_bad_check_is_not_an_outage(self):
        self.assertEqual(history("UUDUU").status()["outages"], [])

    def test_offline_is_unknown_and_not_an_outage(self):
        s = history("UUOOO").status()
        self.assertEqual((s["status"], s["stage"], s["outages"]), ("UNKNOWN", None, []))
        self.assertEqual(s["since"], at(2))

    def test_short_offline_does_not_split_an_outage(self):
        s = history("DDODD").status()
        self.assertEqual(s["outages"], [{"start": at(0), "end": None}])
        self.assertEqual(s["since"], at(0))

    def test_offline_breaks_the_row_of_matches(self):
        self.assertEqual(history("UUDOD").status()["status"], "UNKNOWN")

    def test_long_silence_ends_what_we_know(self):
        s = history("DD" + "-" * 60 + "DD").status()
        self.assertEqual(s["outages"], [{"start": at(62), "end": None}, {"start": at(0), "end": at(1)}])
        self.assertEqual(s["since"], at(62))

    def test_a_stop_needs_two_new_results(self):
        self.assertEqual(history("UU-----U").status()["status"], "UNKNOWN")

    def test_outage_ends_at_first_up(self):
        self.assertEqual(history("DDDUU").status()["outages"], [{"start": at(0), "end": at(3)}])

    def test_keeps_latest_50_outages_newest_first(self):
        s = history("DDUU" * 60).status()
        self.assertEqual(len(s["outages"]), 50)
        self.assertEqual(s["outages"][0]["start"], at(236))

    def test_uptime(self):
        self.assertEqual(History().status(), None)
        self.assertEqual(history("O").status()["uptime"], {"day": None, "week": None})
        self.assertEqual(history("UUUDO").status()["uptime"], {"day": .75, "week": .75})
        h = history("DD")
        for i in range(2):
            h.add(row(2 * 24 * 60 + i, "UP"))
        self.assertEqual(h.status()["uptime"], {"day": 1, "week": .5})


class Published(unittest.TestCase):
    def test_raw_errors_never_leave(self):
        secret = "[Errno 111] refused 10.1.2.3 <script>"
        for stage in ("dns", "tcp", "tls", "http", "content", "odd"):
            text = public_detail(row(0, "DOWN", stage, secret))
            self.assertNotIn("10.1.2.3", text)
            self.assertNotIn("<", text)
        self.assertEqual(public_detail(row(0, "DOWN", "http", "HTTP 503", http_code=503)), "HTTP 503")
        self.assertEqual(public_detail(row(0, "DOWN", "tcp", "timed out")), "timed out")
        self.assertEqual(public_detail(row(0, "OFFLINE", "dns", secret)), "our own internet is down")

    def test_log_has_only_the_allowed_columns(self):
        h = History()
        for i in range(70):
            h.add(row(i, "UP", ip="1.2.3.4", server="IIS", final_url="x", certificate="y", dns_ms="5", http_ms=400))
        log = h.log()
        self.assertEqual(len(log), 60)
        self.assertEqual(set(log[0]), {"time", "status", "stage", "detail", "dns_ms", "tcp_ms", "tls_ms", "http_ms"})
        self.assertEqual((log[-1]["dns_ms"], log[-1]["tcp_ms"], log[-1]["http_ms"]), (5, None, 400))
        self.assertLess(log[0]["time"], log[-1]["time"])


class Files(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        for name, path in (("PUBLIC", self.folder / "public"), ("AUDIT", self.folder / "ismis_audit.csv")):
            p = mock.patch.object(checker, name, path)
            p.start()
            self.addCleanup(p.stop)
        checker.PUBLIC.mkdir()
        p = mock.patch.object(checker.monitor, "AUDIT", checker.AUDIT)
        p.start()
        self.addCleanup(p.stop)

    def test_restart_rebuilds_history_and_survives_a_torn_line(self):
        for i, s in enumerate(["DOWN", "DOWN", "UP", "UP"]):
            checker.monitor.save(dict.fromkeys(checker.monitor.FIELDS, "") | row(i, s))
        with checker.AUDIT.open("a") as f:
            f.write("2027-01-01 08:0")
        h = checker.load()
        self.assertEqual(h.status()["status"], "UP")
        checker.monitor.save(dict.fromkeys(checker.monitor.FIELDS, "") | row(4, "UP"))
        self.assertEqual(len(checker.load().log()), 5)
        self.assertEqual(h.status()["outages"], [{"start": at(0), "end": at(2)}])

    def test_publish(self):
        checker.publish(history("UU"))
        s = json.loads((checker.PUBLIC / "status.json").read_text())
        self.assertEqual(set(s), {"status", "since", "checkedAt", "stage", "detail", "responseMs", "screenshotAt", "uptime", "outages"})
        self.assertIsNone(s["screenshotAt"])
        (checker.PUBLIC / "screen.jpg").write_bytes(b"x")
        checker.publish(history("UU"))
        self.assertRegex(json.loads((checker.PUBLIC / "status.json").read_text())["screenshotAt"], r"\+08:00$")
        self.assertEqual({p.name for p in checker.PUBLIC.iterdir()}, {"status.json", "log.json", "screen.jpg"})

    def test_a_broken_screenshot_is_only_reported(self):
        for command in (["no-such-program"], [checker.sys.executable, "-c", "raise SystemExit(1)"],
                        [checker.sys.executable, "-c", "import time; time.sleep(30)"]):
            with mock.patch.object(checker, "SHOT", command), mock.patch.object(checker, "SHOT_LIMIT", 1):
                self.assertFalse(checker.screenshot())


class FakeIsmis(unittest.TestCase):
    def test_real_checks_against_a_fake_server(self):
        answer = {"code": 200, "title": "ISMIS"}

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                body = f"<title>{answer['title']}</title>".encode()
                self.send_response(answer["code"])
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        with mock.patch.object(checker.monitor, "URL", url), \
                mock.patch.object(checker.monitor, "internet_works", lambda: True):
            self.assertEqual(checker.check()["status"], "UP")
            answer["code"] = 503
            r = checker.check()
            self.assertEqual((r["status"], r["stage"], public_detail(r)), ("DOWN", "http", "HTTP 503"))
            answer.update(code=200, title="Under maintenance")
            self.assertEqual(public_detail(checker.check()), "error page")
            server.shutdown()
            server.server_close()
            self.assertEqual(checker.check()["status"], "DOWN")
            with mock.patch.object(checker.monitor, "internet_works", lambda: False):
                self.assertEqual(checker.check()["status"], "OFFLINE")


if __name__ == "__main__":
    unittest.main()
