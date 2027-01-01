"""python tools/check_models.py [folder]    Are the cats and rooms light enough, and is nothing missing?"""
import gzip
import json
import struct
import sys
from pathlib import Path

FOLDER = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "web" / "public"
TRIANGLES, PARTS, BYTES, LOOKS = 12_000, 2, 500_000, 6      # parts: the body and its outline, plus a shadow in the page
CLIPS = {"idle_stare", "turn_to_monitor", "wait", "wait_tired", "wait_unhinged", "check_failed", "celebrate",
         "celebrate_loop", "walk", "sit_down", "sit", "sit_type", "sit_think", "nap", "wave", "shrug"}
BONES = {"root", "head", "belly", "scream", "pot", "ladle", *(f"{b}_{s}" for s in ("left", "right") for b in (
    "ear", "pupil", "blink", "lid", "leg", "arm", "fore")), *(f"tail_{i}" for i in range(5))}


def read(stem):
    data = (FOLDER / f"{stem}.glb").read_bytes()
    gltf = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    parts = [p for m in gltf["meshes"] for p in m["primitives"]]
    return data, gltf, parts, sum(gltf["accessors"][p["indices"]]["count"] // 3 for p in parts)


def check_room(stem, needed):
    """A room may have 40k triangles and 60 parts, and the page needs some of them by name."""
    _, gltf, parts, triangles = read(stem)
    missing = needed - {n.get("name") for n in gltf["nodes"]}
    print(f"{stem}: {triangles} triangles, {len(parts)} parts")
    return [f"{stem}: {what}" for what, bad in {
        "too many triangles": triangles > 40_000, "too many parts": len(parts) > 60, f"missing: {missing}": missing}.items() if bad]


def check(stem):
    data, gltf, parts, triangles = read(stem)
    size = len(gzip.compress(data))
    girl = stem == "character_girl"
    looks = sum(f.stem.startswith("character_girl_") == girl for f in FOLDER.glob("character_*.png"))
    print(f"{stem}: {triangles} triangles, {len(parts)} parts, {size / 1000:.0f} KB compressed, {looks} looks")
    return [f"{stem}: {what}" for what, bad in {
        "too many triangles": triangles > TRIANGLES, "too many parts": len(parts) > PARTS, "file too big": size > BYTES,
        "no outline material": "line" not in {m["name"] for m in gltf["materials"]}, "looks missing": looks != LOOKS,
        f"clips differ: {CLIPS ^ {a['name'] for a in gltf['animations']}}": CLIPS != {a["name"] for a in gltf["animations"]},
        f"bones missing: {BONES - {n.get('name') for n in gltf['nodes']}}": not BONES <= {n.get("name") for n in gltf["nodes"]},
    }.items() if bad]


problems = check("character") + check("character_girl") + (
    check_room("lab", {"lab", "board_0", "board_1", "door_sign", "tv", "hand_hour", "hand_minute"}) if (FOLDER / "lab.glb").exists() else ["lab.glb is missing"])
print("\n".join(problems) or "ok")
sys.exit(bool(problems))
