"""ISMIS uptime checker. No login, no dependencies.

  python ismis_monitor.py            loop until Ctrl+C
  python ismis_monitor.py --once     one check (exit 0 = UP, 1 = not UP)
  python ismis_monitor.py --report   summarize ismis_audit.csv
  python ismis_monitor.py --test     show the alert now
"""
import csv
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

URL = "https://ismis.usc.edu.ph/"
INTERVAL = 60    # seconds between checks
TIMEOUT = 20     # seconds before a check counts as DOWN
HERE = Path(__file__).resolve().parent
SOUND = HERE / "sound.mp3"
PICTURE = HERE / "pic.jpg"
AUDIT = HERE / "ismis_audit.csv"
NTFY_TOPIC = ""  # optional phone alerts: a long random topic name from the ntfy app

FIELDS = ["time", "status", "stage", "detail", "ip", "dns_ms", "tcp_ms", "tls_ms", "http_ms",
          "http_code", "bytes", "title", "server", "final_url", "certificate"]
BROKEN = re.compile(r"maintenance|unavailable|server error|runtime error|bad gateway", re.I)
TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)

# Nothing private is sent, so a certificate problem is recorded, not reported as an outage.
UNVERIFIED = ssl.create_default_context()
UNVERIFIED.check_hostname = False
UNVERIFIED.verify_mode = ssl.CERT_NONE


def timed(row, field, action):
    """Run action and record its duration in milliseconds, even if it fails."""
    start = time.monotonic()
    try:
        return action()
    finally:
        row[field] = round((time.monotonic() - start) * 1000)


def handshake(host, port, context):
    with socket.create_connection((host, port), timeout=TIMEOUT) as raw:
        with context.wrap_socket(raw, server_hostname=host) as tls:
            return tls.getpeercert()


def probe(row):
    """Test DNS, TCP, TLS and HTTP in order, filling in row. Raises on failure."""
    parts = urlsplit(URL)
    host, port = parts.hostname, parts.port or (443 if parts.scheme == "https" else 80)

    row["stage"] = "dns"
    found = timed(row, "dns_ms", lambda: socket.getaddrinfo(host, port, type=socket.SOCK_STREAM))
    row["ip"] = found[0][4][0]

    row["stage"] = "tcp"
    timed(row, "tcp_ms", lambda: socket.create_connection((host, port), timeout=TIMEOUT)).close()

    if parts.scheme == "https":
        row["stage"] = "tls"
        try:
            cert = timed(row, "tls_ms",
                         lambda: handshake(host, port, ssl.create_default_context()))
            row["certificate"] = f"valid until {cert['notAfter']}"
        except ssl.SSLCertVerificationError as e:
            row["certificate"] = f"not verified: {e.verify_message}"

    row["stage"] = "http"
    request = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (uptime-check)"})

    def fetch():
        try:
            response = urllib.request.urlopen(request, timeout=TIMEOUT, context=UNVERIFIED)
        except urllib.error.HTTPError as e:
            response = e  # still a response, so record its details
        with response:
            return response, response.read(1_000_000)

    response, body = timed(row, "http_ms", fetch)
    title = TITLE.search(body.decode("utf-8", "replace"))
    row.update(
        http_code=response.status, bytes=len(body), final_url=response.url,
        server=response.headers.get("Server", ""),
        title=" ".join(title.group(1).split())[:200] if title else "",
    )
    if response.status >= 400:
        raise OSError(f"HTTP {response.status}")
    row["stage"] = "content"
    if urlsplit(response.url).hostname != host:
        raise OSError(f"redirected to {urlsplit(response.url).hostname}")
    if match := BROKEN.search(row["title"]):
        raise OSError(f"error page: {match.group(0)}")


def internet_works():
    for address in (("1.1.1.1", 443), ("8.8.8.8", 443)):
        try:
            socket.create_connection(address, timeout=5).close()
            return True
        except OSError:
            pass
    return False


def check():
    """Return one audit row with status UP, DOWN or OFFLINE (your own connection)."""
    row = dict.fromkeys(FIELDS, "")
    row["time"] = datetime.now().isoformat(sep=" ", timespec="seconds")
    try:
        probe(row)
        row.update(status="UP", stage="", detail=f"HTTP {row['http_code']}")
    except Exception as e:  # any failure is a result to record, not a crash
        row["detail"] = str(getattr(e, "reason", "") or e) or type(e).__name__
        got_reply = row["http_code"] != ""
        row["status"] = "DOWN" if got_reply or internet_works() else "OFFLINE"
    return row


def save(row):
    try:
        is_new = not AUDIT.exists()
        with AUDIT.open("a", newline="", encoding="utf-8-sig" if is_new else "utf-8") as f:
            writer = csv.DictWriter(f, FIELDS)
            if is_new:
                writer.writeheader()
            writer.writerow(row)
    except OSError as e:
        print(f"  not saved, close {AUDIT.name} if it is open in Excel: {e}")


def show(row):
    timings = "  ".join(f"{n} {row[n + '_ms']}ms" for n in ("dns", "tcp", "tls", "http")
                        if row[n + "_ms"] != "")
    where = f"[{row['stage']}] " if row["stage"] else ""
    print(f"{row['time']}  {row['status']:<7}  {where}{row['detail']}  ({timings})", flush=True)


def report():
    if not AUDIT.exists():
        print("No audit data yet. Run the checker first.")
        return 1
    with AUDIT.open(newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        print("No audit data yet. Run the checker first.")
        return 1
    for row in rows:
        row["when"] = datetime.fromisoformat(row["time"])
    count = Counter(row["status"] for row in rows)
    measured = count["UP"] + count["DOWN"]

    print(f"ISMIS audit: {rows[0]['time']} to {rows[-1]['time']}")
    print(f"Checks: {len(rows)}  (UP {count['UP']}, DOWN {count['DOWN']}, "
          f"your internet offline {count['OFFLINE']})")
    if measured:
        print(f"Uptime: {count['UP'] / measured:.2%} of checks, excluding offline ones")

    times = sorted(int(row["http_ms"]) for row in rows if row["status"] == "UP")
    if times:
        print(f"Page load: median {times[len(times) // 2]}ms, "
              f"95th percentile {times[int((len(times) - 1) * 0.95)]}ms, slowest {times[-1]}ms")

    causes = Counter((row["stage"], row["detail"]) for row in rows if row["status"] == "DOWN")
    if causes:
        print("\nFailure causes:")
        for (stage, detail), total in causes.most_common():
            print(f"  {total:>5}x  [{stage}] {detail}")

    outages, current, last = [], None, None
    for row in rows:
        # Nothing is known about time when the checker was stopped or offline.
        gap = row["status"] == "OFFLINE" or (
            last and (row["when"] - last).total_seconds() > INTERVAL + 5 * TIMEOUT)
        last = row["when"]
        if current and gap:
            current["gap"] = True
        if row["status"] == "DOWN" and not current:
            current = {"start": row["when"], "end": None, "gap": False}
            outages.append(current)
        elif row["status"] == "UP" and current:
            current["end"] = row["when"]
            current = None
    if outages:
        print("\nOutages:")
        for o in outages:
            length = (o["end"] or last) - o["start"]
            end = f"{o['end']}" if o["end"] else "not recovered as of last check"
            note = "  (approximate: monitoring gap)" if o["gap"] else ""
            print(f"  {o['start']} to {end}  {length}{note}")
        total = sum(((o["end"] or last) - o["start"] for o in outages), timedelta())
        print(f"  Total: {len(outages)} outage(s), {total}")
    return 0


# Picture window built with Windows' own PowerShell. Single quotes only, so that it
# survives being passed on the command line. Exits with an error if anything fails.
PICTURE_SCRIPT = r'''
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$image = [System.Drawing.Image]::FromFile($env:ISMIS_PICTURE)
if ($image.PropertyIdList -contains 274) {
    switch ($image.GetPropertyItem(274).Value[0]) {
        3 { $image.RotateFlip('Rotate180FlipNone') }
        6 { $image.RotateFlip('Rotate90FlipNone') }
        8 { $image.RotateFlip('Rotate270FlipNone') }
    }
}
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$fitWidth = $screen.Width * 0.8 / $image.Width
$fitHeight = ($screen.Height * 0.8 - 50) / $image.Height
$scale = [Math]::Min(1, [Math]::Min($fitWidth, $fitHeight))
$width = [Math]::Max(360, [int]($image.Width * $scale))
$height = [int]($image.Height * $scale) + 50

$form = New-Object System.Windows.Forms.Form
$form.Text = 'ISMIS'
$form.TopMost = $true
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object System.Drawing.Size($width, $height)
$form.KeyPreview = $true
$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $form.Close() } })
$form.Add_Shown({ $form.Activate() })

$picture = New-Object System.Windows.Forms.PictureBox
$picture.Dock = 'Fill'
$picture.SizeMode = 'Zoom'
$picture.Image = $image
$picture.Add_Click({ $form.Close() })

$label = New-Object System.Windows.Forms.Label
$label.Dock = 'Bottom'
$label.Height = 50
$label.TextAlign = 'MiddleCenter'
$label.Font = New-Object System.Drawing.Font('Segoe UI', 14)
$label.Text = $env:ISMIS_MESSAGE

$form.Controls.Add($picture)
$form.Controls.Add($label)
[void]$form.ShowDialog()
'''


def show_picture(message):
    """Show PICTURE on Windows until it is closed. Return False if that failed."""
    if not PICTURE.exists():
        print(f"  {PICTURE} not found, using the plain popup")
        return False
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-Command", PICTURE_SCRIPT],
            env={**os.environ, "ISMIS_PICTURE": str(PICTURE), "ISMIS_MESSAGE": message},
            capture_output=True, text=True, errors="replace",
            creationflags=0x08000000,  # no extra console window
        )
    except OSError as e:
        print(f"  picture failed: {e}")
        return False
    if result.returncode:
        print(f"  picture failed: {result.stderr.strip()[:300]}")
    return result.returncode == 0


def popup_windows(message):
    import ctypes
    import winsound

    mci = ctypes.windll.winmm.mciSendStringW  # built-in Windows MP3 playback
    error = mci(f'open "{SOUND}" type mpegvideo alias alert', None, 0, None)
    if not error:
        error = mci("play alert", None, 0, None)
    if error:
        print(f"  could not play {SOUND} (MCI error {error}), beeping instead")
        for _ in range(3):
            winsound.Beep(1000, 300)
            winsound.Beep(1500, 300)
    # Both popups wait until closed.
    if not show_picture(message):
        # Information icon, always on top, brought to the front
        ctypes.windll.user32.MessageBoxW(None, message, "ISMIS", 0x40 | 0x1000 | 0x10000)
    mci("close alert", None, 0, None)  # closing the popup stops the sound


def popup(message):
    """Show a desktop alert and play SOUND."""
    if sys.platform == "win32":
        popup_windows(message)
        return
    if sys.platform == "darwin":
        alert = ["osascript", "-e", f'display notification "{message}" with title "ISMIS"']
        players = [["afplay"]]
    else:
        icon = ["-i", str(PICTURE)] if PICTURE.exists() else []
        alert = ["notify-send", "-u", "critical", *icon, "ISMIS", message]
        players = [["mpv", "--no-video"], ["ffplay", "-nodisp", "-autoexit"]]
    player = next((cmd for cmd in players if shutil.which(cmd[0])), None)
    commands = [alert]
    if player and SOUND.exists():
        commands.append([*player, str(SOUND)])
    else:
        print(f"  no sound: {SOUND} or an audio player (mpv, ffplay) is missing")
    for command in commands:
        try:
            subprocess.run(command, check=True, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL)
        except (OSError, subprocess.CalledProcessError) as e:
            print(f"  alert failed: {e}")


def notify(message, up):
    print("\a", end="", flush=True)
    if up:  # in a thread, so an unclosed popup does not pause the checks
        threading.Thread(target=popup, args=(message,), daemon=True).start()
    if NTFY_TOPIC:
        try:
            urllib.request.urlopen(
                f"https://ntfy.sh/{NTFY_TOPIC}", data=message.encode(), timeout=10
            ).close()
        except OSError as e:
            print(f"  ntfy failed: {e}")


def main():
    if "--test" in sys.argv:
        popup("Test alert: ISMIS is UP")
        return 0
    if "--report" in sys.argv:
        return report()

    previous = None
    while True:
        row = check()
        status = row["status"]
        show(row)
        save(row)
        if "--once" in sys.argv:
            return 0 if status == "UP" else 1
        if status != "OFFLINE":  # your own connection dropping is not an ISMIS change
            if status != previous and (status == "UP" or previous):
                notify(f"ISMIS is {status} ({row['detail']})", status == "UP")
            previous = status
        time.sleep(INTERVAL)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nStopped. Run with --report for a summary.")
