"""Admin for the cat's sounds. Uploads go to the shared volume that nginx serves at /sounds/."""
import hmac
import json
import os
import secrets
import sys
import tempfile
import time
from functools import wraps
from pathlib import Path

from flask import Flask, abort, g, jsonify, redirect, render_template, request, session

SOUNDS = Path(os.environ.get("SOUNDS_DIR", "/data/sounds"))
INDEX = SOUNDS / "sounds.json"
PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
MAX_BYTES = 3 * 1024 * 1024
TRIES, WINDOW = 5, 300      # wrong passwords allowed per address, in seconds

# slot: (name, when it plays, has a built-in sound)
SLOTS = {
    "scream": ("Scream", "ISMIS comes back and the cat leaps up", True),
    "clang": ("Kaldero hit", "Every hit while celebrating, 4 times a second. Keep it under half a second.", True),
    "head": ("Head pat", "Someone pokes the head", True),
    "ear": ("Ear poke", "Someone pokes an ear", True),
    "belly": ("Belly poke", "Someone pokes the belly", True),
    "tail": ("Tail pull", "Someone pokes the tail", True),
    "feet": ("Foot poke", "Someone pokes the feet", True),
    "enough": ("Had enough", "Five quick pokes in a row", True),
    "sigh": ("Long sigh", "A check says ISMIS is still down", False),
    "snore": ("Snore", "The cat falls asleep waiting", False),
}

if len(PASSWORD) < 12:
    sys.exit("Set ADMIN_PASSWORD in .env to at least 12 characters.")

app = Flask(__name__)
app.config.update(
    SECRET_KEY=secrets.token_bytes(32),     # restarting the container signs everyone out
    MAX_CONTENT_LENGTH=MAX_BYTES + 64 * 1024,
    SESSION_COOKIE_SECURE=True,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Strict",
    SESSION_COOKIE_PATH="/admin/",
    PERMANENT_SESSION_LIFETIME=8 * 3600,
)
failures = {}


def read_index():
    try:
        return json.loads(INDEX.read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def write(path, data):
    """Write next to the target, then swap, so nginx never serves half a file."""
    with tempfile.NamedTemporaryFile(dir=SOUNDS, delete=False) as f:
        f.write(data)
    os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def save_index(index):
    write(INDEX, json.dumps(index, indent=1).encode())


def sound_type(data):
    """Trust the bytes, not the file name."""
    if data[:3] == b"ID3" or (data[0] == 0xFF and data[1] & 0xE6 == 0xE2):
        return "mp3"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data[:4] == b"OggS":
        return "ogg"
    if data[4:8] == b"ftyp":
        return "m4a"
    return None


def signed_in(view):
    @wraps(view)
    def check(*args, **kwargs):
        if not session.get("ok"):
            return (jsonify(error="Sign in again."), 401) if request.method != "GET" else redirect("/admin/login")
        if request.method != "GET" and not hmac.compare_digest(
                request.headers.get("X-Token", ""), session["token"]):
            abort(403)
        return view(*args, **kwargs)
    return check


@app.before_request
def nonce():
    g.nonce = secrets.token_urlsafe(16)


@app.after_request
def headers(response):
    response.headers["Content-Security-Policy"] = (
        f"default-src 'none'; script-src 'nonce-{g.nonce}'; style-src 'nonce-{g.nonce}'; "
        "connect-src 'self'; media-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(413)
def too_big(_):
    return jsonify(error="That file is over 3 MB. Trim it or export it as MP3."), 413


@app.route("/admin/login", methods=["GET", "POST"])
def login():
    error = None
    if request.method == "POST":
        who, now = request.headers.get("X-Real-IP", request.remote_addr), time.time()
        for address in [a for a, times in failures.items() if now - times[-1] > WINDOW]:
            del failures[address]
        recent = [t for t in failures.get(who, []) if now - t < WINDOW]
        if len(recent) >= TRIES:
            error = "Too many wrong passwords. Wait five minutes."
        elif hmac.compare_digest(request.form.get("password", "").encode(), PASSWORD.encode()):
            failures.pop(who, None)
            session.clear()
            session.permanent = True
            session.update(ok=True, token=secrets.token_urlsafe(32))
            return redirect("/admin/")
        else:
            failures[who] = [*recent, now]
            error = "Wrong password."
    return render_template("page.html", login=True, error=error), 401 if error else 200


@app.get("/admin/")
@signed_in
def home():
    return render_template("page.html", login=False, slots=SLOTS, index=read_index(), token=session["token"])


@app.post("/admin/logout")
@signed_in
def logout():
    session.clear()
    return jsonify(ok=True)


@app.post("/admin/sounds/<slot>")
@signed_in
def upload(slot):
    if slot not in SLOTS:
        abort(404)
    file = request.files.get("file")
    data = file.read(MAX_BYTES + 1) if file else b""
    if len(data) > MAX_BYTES:
        return too_big(None)
    kind = sound_type(data) if len(data) > 64 else None
    if not kind:
        return jsonify(error="Use an MP3, WAV, OGG or M4A file."), 400
    index = read_index()
    old = index.get(slot, {})
    # A new name for every upload, so browsers never play a stale copy
    name = f"{slot}-{secrets.token_hex(6)}.{kind}"
    write(SOUNDS / name, data)
    index[slot] = {"file": name, "volume": old.get("volume", 0.8), "title": (file.filename or name)[:80]}
    save_index(index)
    if old:
        (SOUNDS / Path(old["file"]).name).unlink(missing_ok=True)
    return jsonify(index[slot])


@app.post("/admin/sounds/<slot>/volume")
@signed_in
def volume(slot):
    index = read_index()
    value = (request.get_json(silent=True) or {}).get("volume")
    if slot not in index or not isinstance(value, (int, float)) or not 0 <= value <= 1:
        abort(400)
    index[slot]["volume"] = round(value, 2)
    save_index(index)
    return jsonify(ok=True)


@app.delete("/admin/sounds/<slot>")
@signed_in
def remove(slot):
    index = read_index()
    old = index.pop(slot, None)
    if old:
        save_index(index)
        (SOUNDS / Path(old["file"]).name).unlink(missing_ok=True)
    return jsonify(ok=True)


SOUNDS.mkdir(parents=True, exist_ok=True)
if not INDEX.exists():
    save_index({})
