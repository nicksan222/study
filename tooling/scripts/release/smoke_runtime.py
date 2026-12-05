"""Verify the shipped server starts, initializes a fresh database and shuts down on stdin EOF."""
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.parse import urlparse

source = Path(sys.argv[1]).resolve()
for notice in ("NOTICE", "LICENSE-MIT", "LICENSE-APACHE", "LICENSE-T3CODE"):
    if not (source / "licenses" / notice).read_text().strip():
        raise RuntimeError(f"Missing bundled license notice: {notice}")
for manifest in (source / "server/node_modules").rglob("package.json"):
    name = json.loads(manifest.read_text()).get("name", "")
    if name in ("mermaid", "@huggingface/transformers", "sqlite-vec") or name.startswith(("@mermaid-js/", "onnxruntime-")):
        raise RuntimeError(f"Retired model or diagram dependency in runtime: {manifest}")
if any((source / "server/apps/server/src/core/ai/diagram").rglob("*.ts")):
    raise RuntimeError("Retired diagram worker in runtime")

if sys.platform.startswith("linux"):
    for manifest in (source / "server/node_modules").rglob("package.json"):
        libc = json.loads(manifest.read_text()).get("libc", [])
        if libc == ["musl"]:
            raise RuntimeError(f"glibc runtime includes a musl-only package: {manifest}")

with tempfile.TemporaryDirectory() as temporary:
    runtime = Path(temporary) / "runtime"
    runtime.mkdir()
    bun = runtime / ("bun.exe" if sys.platform == "win32" else "bun")
    shutil.copy2(source / bun.name, bun)
    if sys.platform == "darwin":
        shutil.copy2(source / "libsqlite3.dylib", runtime / "libsqlite3.dylib")
    shutil.copytree(source / "server", runtime / "server", symlinks=True)
    # Probe the production library, pinned ABI and backend setup without installing a model.
    speech = subprocess.run(
        [str(bun), str(runtime / "server/apps/server/src/core/speech/speech-worker.ts"), "--probe"],
        text=True, capture_output=True, timeout=60, cwd=temporary,
    )
    try:
        initialization = json.loads(speech.stdout)
    except json.JSONDecodeError:
        initialization = None
    if (
        speech.returncode != 0
        or not isinstance(initialization, dict)
        or initialization.keys() != {"initialized"}
        or initialization["initialized"] is not True
    ):
        raise RuntimeError(
            f"Bundled speech runtime initialization failed (exit {speech.returncode}). "
            f"stdout={speech.stdout.strip()!r} stderr={speech.stderr.strip()!r}"
        )
    database = Path(temporary) / "study.sqlite"
    result = subprocess.run(
        [str(bun), "src/main.ts"],
        input="", text=True, capture_output=True, timeout=60, cwd=runtime / "server/apps/server",
        env=dict(os.environ, STUDY_DATABASE=str(database)),
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    ready = json.loads(result.stdout.strip())
    url = urlparse(ready["url"])
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
        raise RuntimeError(f"Invalid server readiness: {ready}")
    if not database.is_file():
        raise RuntimeError("Packaged server did not create its database")
    reopened = subprocess.run(
        [str(bun), "src/main.ts"],
        input="", text=True, capture_output=True, timeout=60, cwd=runtime / "server/apps/server",
        env=dict(os.environ, STUDY_DATABASE=str(database)),
    )
    if reopened.returncode:
        raise RuntimeError(reopened.stderr)
    if not json.loads(reopened.stdout.strip()).get("url"):
        raise RuntimeError("Packaged server did not reopen its database")
