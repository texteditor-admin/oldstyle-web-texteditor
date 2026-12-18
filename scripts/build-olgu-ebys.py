import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
OLGU_DIR = DIST / "olgu-ebys"
ESBUILD = ROOT / "node_modules" / "@esbuild" / "win32-x64" / "esbuild.exe"
ENTRY = ROOT / "src" / "index.ts"


def run_esbuild(args: list[str]) -> None:
    if not ESBUILD.exists():
        raise FileNotFoundError(f"esbuild binary not found at: {ESBUILD}")
    cmd = [str(ESBUILD), str(ENTRY), *args]
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True)
    if res.returncode != 0:
        sys.stderr.write(res.stdout)
        sys.stderr.write(res.stderr)
        raise RuntimeError(f"esbuild failed ({res.returncode}): {' '.join(cmd)}")


def write_umd_from_iife(iife_path: Path, umd_path: Path) -> None:
    iife_code = iife_path.read_text(encoding="utf-8")
    # Strip sourceMappingURL comment before wrapping
    lines = iife_code.splitlines()
    if lines and lines[-1].startswith("//# sourceMappingURL="):
        lines = lines[:-1]
    body = "\n".join(lines)

    umd_code = (
        "(function(root, factory) {\n"
        "  if (typeof module === 'object' && typeof module.exports === 'object') {\n"
        "    module.exports = factory();\n"
        "  } else if (typeof define === 'function' && define.amd) {\n"
        "    define([], factory);\n"
        "  } else {\n"
        "    root.OldStyleWebTextEditor = factory();\n"
        "  }\n"
        "})(typeof self !== 'undefined' ? self : this, function() {\n"
        f"{body}\n"
        "  return typeof OldStyleWebTextEditor !== 'undefined' ? OldStyleWebTextEditor : (typeof window !== 'undefined' ? window.OldStyleWebTextEditor : undefined);\n"
        "});\n"
    )
    umd_path.write_text(umd_code, encoding="utf-8")


def generate_olgu_ebys_package(iife_path: Path, css_path: Path) -> None:
    OLGU_DIR.mkdir(parents=True, exist_ok=True)
    adapters_dir = OLGU_DIR / "adapters"
    adapters_dir.mkdir(parents=True, exist_ok=True)

    css_text = css_path.read_text(encoding="utf-8")
    iife_lines = iife_path.read_text(encoding="utf-8").splitlines()
    if iife_lines and iife_lines[-1].startswith("//# sourceMappingURL="):
        iife_lines = iife_lines[:-1]
    iife_body = "\n".join(iife_lines)

    css_json = json.dumps(css_text, ensure_ascii=False)

    ckeditor_js = (
        "/*! OldStyle Web Text Editor - Olgu EBYS Drop-in CKEditor 4 Replacement */\n"
        "(function(root, doc) {\n"
        "  if (doc && !doc.getElementById('oldstyle-web-texteditor-css')) {\n"
        "    var style = doc.createElement('style');\n"
        "    style.id = 'oldstyle-web-texteditor-css';\n"
        "    style.type = 'text/css';\n"
        f"    style.textContent = {css_json};\n"
        "    var targetHead = doc.head || doc.getElementsByTagName('head')[0] || doc.documentElement;\n"
        "    if (targetHead) targetHead.appendChild(style);\n"
        "  }\n"
        "  root.__OLDSTYLE_SKIP_AMD_AUTO_DEFINE__ = true;\n"
        "  (function(define) {\n"
        f"{iife_body}\n"
        "  }).call(root, undefined);\n"
        "})(typeof window !== 'undefined' ? window : this, typeof document !== 'undefined' ? document : null);\n"
        "if (typeof define === 'function' && define.amd) {\n"
        "  try {\n"
        "    define('ckeditor-core', [], function() { return window.CKEDITOR; });\n"
        "  } catch (e) {}\n"
        "}\n"
        "if (typeof console !== 'undefined' && console.info) {\n"
        "  console.info('[OldStyle Web Text Editor] Olgu EBYS CKEditor 4 drop-in aktif.');\n"
        "}\n"
    )

    jquery_adapter_js = (
        "/*! OldStyle Web Text Editor - Olgu EBYS jQuery Adapter Stub */\n"
        "(function(root) {\n"
        "  function attach($) {\n"
        "    var jq = $ || root.jQuery || root.$;\n"
        "    if (jq && root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.registerJQueryAdapter === 'function') {\n"
        "      root.OldStyleWebTextEditor.registerJQueryAdapter(jq);\n"
        "    }\n"
        "    if (root.OldStyleWebTextEditor && typeof root.OldStyleWebTextEditor.initCKEditorShim === 'function') {\n"
        "      root.OldStyleWebTextEditor.initCKEditorShim();\n"
        "    }\n"
        "    return jq;\n"
        "  }\n"
        "  if (typeof define === 'function' && define.amd) {\n"
        "    try {\n"
        "      define('ckeditor', ['jquery', 'ckeditor-core'], function($) {\n"
        "        return attach($);\n"
        "      });\n"
        "    } catch (e) {\n"
        "      attach(root.jQuery || root.$);\n"
        "    }\n"
        "  } else {\n"
        "    attach(root.jQuery || root.$);\n"
        "  }\n"
        "})(typeof window !== 'undefined' ? window : this);\n"
    )

    (OLGU_DIR / "ckeditor.js").write_text(ckeditor_js, encoding="utf-8")
    (adapters_dir / "jquery.js").write_text(jquery_adapter_js, encoding="utf-8")


def main() -> None:
    DIST.mkdir(parents=True, exist_ok=True)

    iife_out = DIST / "oldstyle-web-texteditor.iife.js"
    es_out = DIST / "oldstyle-web-texteditor.es.js"
    umd_out = DIST / "oldstyle-web-texteditor.umd.js"
    css_out = DIST / "oldstyle-web-texteditor.css"

    print("[1/4] Building IIFE + CSS bundle with esbuild...")
    run_esbuild([
        "--bundle",
        "--platform=browser",
        "--target=es2020",
        "--format=iife",
        "--global-name=OldStyleWebTextEditor",
        "--minify",
        f"--outfile={iife_out}",
    ])

    iife_css = DIST / "oldstyle-web-texteditor.iife.css"
    if iife_css.exists():
        iife_css.replace(css_out)

    print("[2/4] Building ESM bundle with esbuild...")
    run_esbuild([
        "--bundle",
        "--platform=browser",
        "--target=es2020",
        "--format=esm",
        "--minify",
        f"--outfile={es_out}",
    ])
    # esbuild also emits oldstyle-web-texteditor.es.css for the ESM entry; keep primary CSS clean
    es_css = DIST / "oldstyle-web-texteditor.es.css"
    if es_css.exists():
        es_css.unlink()

    print("[3/4] Generating UMD bundle & legacy aliases...")
    write_umd_from_iife(iife_out, umd_out)
    for map_file in DIST.glob("*.map"):
        map_file.unlink()

    copy_pairs = [
        ("oldstyle-web-texteditor.umd.js", "resmi-yazi-editor.umd.js"),
        ("oldstyle-web-texteditor.es.js", "resmi-yazi-editor.es.js"),
        ("oldstyle-web-texteditor.iife.js", "resmi-yazi-editor.iife.js"),
        ("oldstyle-web-texteditor.css", "resmi-yazi-editor.css"),
    ]
    for src_name, dest_name in copy_pairs:
        src_p = DIST / src_name
        dest_p = DIST / dest_name
        if src_p.exists():
            shutil.copyfile(src_p, dest_p)

    print("[4/4] Generating dist/olgu-ebys/ drop-in preview package...")
    generate_olgu_ebys_package(iife_out, css_out)

    for p in [iife_out, es_out, umd_out, css_out, OLGU_DIR / "ckeditor.js", OLGU_DIR / "adapters" / "jquery.js"]:
        size_kb = p.stat().st_size / 1024.0
        print(f"  OK: {p.relative_to(ROOT)} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
