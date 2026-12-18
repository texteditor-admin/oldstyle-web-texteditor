import json
import shutil
import struct
import subprocess
import sys
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_EXT = ROOT / "chrome-extension"
DIST = ROOT / "dist"
OLGU_DIR = DIST / "olgu-ebys"
OUT_DIR = DIST / "chrome-extension"
ZIP_PATH = DIST / "oldstyle-ebys-chrome-extension.zip"
ZIP_TOP_FOLDER = "oldstyle-ebys-extension"


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    crc = zlib.crc32(chunk) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", crc)


def render_icon_rgba(size: int) -> bytes:
    """Render a crisp royal-blue rounded badge with a white A4 sheet & text lines."""
    rows = bytearray()
    radius = size * 0.22
    pad = size * 0.04
    doc_l = size * 0.26
    doc_r = size * 0.74
    doc_t = size * 0.17
    doc_b = size * 0.83
    fold = size * 0.15

    # Supersample 2x2 for smooth anti-aliased edges
    samples = (0.25, 0.75)

    for y in range(size):
        rows.append(0)  # PNG filter type 0 (None)
        for x in range(size):
            r_acc = g_acc = b_acc = a_acc = 0.0
            for sy in samples:
                for sx in samples:
                    px = x + sx
                    py = y + sy

                    # Signed distance approximation for outer rounded square
                    dx = max(pad + radius - px, 0.0, px - (size - pad - radius))
                    dy = max(pad + radius - py, 0.0, py - (size - pad - radius))
                    in_badge = (dx * dx + dy * dy) <= radius * radius

                    if not in_badge:
                        continue

                    # Subtle top-to-bottom blue gradient (#2563eb -> #1e3a8a)
                    t = py / size
                    cr = 37 + (30 - 37) * t
                    cg = 99 + (58 - 99) * t
                    cb = 235 + (138 - 235) * t

                    # Inner white A4 sheet with folded top-right corner
                    in_doc = (doc_l <= px <= doc_r) and (doc_t <= py <= doc_b)
                    in_fold_cut = (px - (doc_r - fold)) + (doc_t + fold - py) > fold and px > (doc_r - fold) and py < (doc_t + fold)
                    if in_doc and not in_fold_cut:
                        cr, cg, cb = 255.0, 255.0, 255.0
                        # Fold triangle shadow
                        if px >= doc_r - fold and py <= doc_t + fold:
                            cr, cg, cb = 203.0, 213.0, 225.0
                        else:
                            # Header accent bar & body lines inside the A4 sheet
                            inner_l = doc_l + size * 0.08
                            inner_r = doc_r - size * 0.08
                            if inner_l <= px <= inner_r:
                                line_h = max(1.0, size * 0.055)
                                y_header = doc_t + size * 0.14
                                y_line1 = doc_t + size * 0.28
                                y_line2 = doc_t + size * 0.41
                                y_line3 = doc_t + size * 0.54
                                if y_header <= py <= y_header + line_h * 1.15 and px <= doc_l + (doc_r - doc_l) * 0.62:
                                    cr, cg, cb = 30.0, 64.0, 175.0
                                elif y_line1 <= py <= y_line1 + line_h:
                                    cr, cg, cb = 71.0, 85.0, 105.0
                                elif y_line2 <= py <= y_line2 + line_h:
                                    cr, cg, cb = 71.0, 85.0, 105.0
                                elif y_line3 <= py <= y_line3 + line_h and px <= doc_l + (doc_r - doc_l) * 0.72:
                                    cr, cg, cb = 100.0, 116.0, 139.0

                    r_acc += cr
                    g_acc += cg
                    b_acc += cb
                    a_acc += 255.0

            count = 4.0
            rows.append(int(round(r_acc / count)))
            rows.append(int(round(g_acc / count)))
            rows.append(int(round(b_acc / count)))
            rows.append(int(round(a_acc / count)))

    return bytes(rows)


def write_png(path: Path, size: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = render_icon_rgba(size)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(raw, level=9)
    png_bytes = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", idat) + png_chunk(b"IEND", b"")
    path.write_bytes(png_bytes)


def validate_package(out_dir: Path, zip_path: Path) -> None:
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    rules = json.loads((out_dir / "rules.json").read_text(encoding="utf-8"))

    if manifest.get("manifest_version") != 3:
        raise RuntimeError("manifest.json must declare manifest_version 3")
    if not isinstance(rules, list) or len(rules) < 2:
        raise RuntimeError("rules.json must contain both ckeditor.js and adapters/jquery.js redirect rules")

    required_files = [
        "manifest.json",
        "rules.json",
        "background.js",
        "popup.html",
        "popup.js",
        "KURULUM.txt",
        "icons/icon16.png",
        "icons/icon48.png",
        "icons/icon128.png",
        "editor/ckeditor.js",
        "editor/adapters/jquery.js",
    ]
    for rel in required_files:
        fp = out_dir / rel
        if not fp.is_file() or fp.stat().st_size == 0:
            raise RuntimeError(f"Missing or empty unpacked extension file: {fp}")
        if rel.endswith(".png"):
            sig = fp.read_bytes()[:8]
            if sig != b"\x89PNG\r\n\x1a\n":
                raise RuntimeError(f"Invalid PNG signature in {fp}")

    with zipfile.ZipFile(zip_path, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"Corrupt ZIP member detected: {bad}")
        names = set(zf.namelist())
        for rel in required_files:
            expected = f"{ZIP_TOP_FOLDER}/{rel}"
            if expected not in names:
                raise RuntimeError(f"Missing expected ZIP entry: {expected}")


def main() -> None:
    if not SRC_EXT.is_dir():
        raise FileNotFoundError(f"Extension source directory not found: {SRC_EXT}")

    print("[1/4] Building fresh Olgu EBYS editor bundle...")
    subprocess.run([sys.executable, str(ROOT / "scripts" / "build-olgu-ebys.py")], cwd=str(ROOT), check=True)

    print("[2/4] Assembling unpacked extension in dist/chrome-extension/...")
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    for src_file in ["manifest.json", "rules.json", "background.js", "popup.html", "popup.js", "KURULUM.txt"]:
        shutil.copy2(SRC_EXT / src_file, OUT_DIR / src_file)

    editor_dir = OUT_DIR / "editor"
    adapters_dir = editor_dir / "adapters"
    adapters_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(OLGU_DIR / "ckeditor.js", editor_dir / "ckeditor.js")
    shutil.copy2(OLGU_DIR / "adapters" / "jquery.js", adapters_dir / "jquery.js")

    print("[3/4] Generating PNG extension icons (16, 48, 128)...")
    for sz in (16, 48, 128):
        write_png(OUT_DIR / "icons" / f"icon{sz}.png", sz)

    print("[4/4] Creating shareable ZIP archive...")
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file_path in sorted(OUT_DIR.rglob("*")):
            if file_path.is_file():
                arcname = f"{ZIP_TOP_FOLDER}/{file_path.relative_to(OUT_DIR).as_posix()}"
                zf.write(file_path, arcname)

    validate_package(OUT_DIR, ZIP_PATH)

    zip_kb = ZIP_PATH.stat().st_size / 1024.0
    print(f"  OK: {OUT_DIR.relative_to(ROOT)} (unpacked extension folder ready)")
    print(f"  OK: {ZIP_PATH.relative_to(ROOT)} ({zip_kb:.1f} KB)")


if __name__ == "__main__":
    main()
