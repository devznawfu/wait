"""python screenshot.py URL FILE    take one picture of the public page, without signing in"""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


def main(url, target):
    target = Path(target)
    temp = target.with_name(f".{target.name}.tmp")
    Path("/tmp/browser/SingletonLock").unlink(missing_ok=True)     # left behind if the last run was killed
    with sync_playwright() as p:
        # The kept profile caches files between pictures, like one person refreshing
        context = p.chromium.launch_persistent_context(
            "/tmp/browser", viewport={"width": 1280, "height": 720}, ignore_https_errors=True,
            accept_downloads=False, service_workers="block", timeout=20_000)
        page = context.pages[0]
        page.on("dialog", lambda d: d.dismiss())
        response = page.goto(url, wait_until="load", timeout=25_000)
        if not response or response.status >= 400:
            sys.exit(f"HTTP {response and response.status}")
        page.wait_for_timeout(1000)
        if urlsplit(page.url).hostname != urlsplit(url).hostname:
            sys.exit("sent to another site")
        page.screenshot(path=temp, type="jpeg", quality=70)
        context.close()
    os.replace(temp, target)


if __name__ == "__main__":
    main(*sys.argv[1:])
