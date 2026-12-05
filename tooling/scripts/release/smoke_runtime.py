"""Verify the shipped server starts, initializes a fresh database and shuts down on stdin EOF."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlparse

source = Path(sys.argv[1]).resolve()
for notice in ("NOTICE", "LICENSE-MIT", "LICENSE-APACHE", "LICENSE-T3CODE"):
    if not (source / "licenses" / notice).read_text().strip():
        raise RuntimeError(f"Missing bundled license notice: {notice}")
for manifest in (source / "server/node_modules").rglob("package.json"):
    name = json.loads(manifest.read_text()).get("name", "")
    if name in ("@study/contracts", "@study/integrations", "@study/testing"):
        raise RuntimeError(f"Retired workspace installed in runtime: {manifest}")
    if name in ("mermaid", "@huggingface/transformers", "sqlite-vec") or name.startswith(("@mermaid-js/", "onnxruntime-")):
        raise RuntimeError(f"Unexpected model or diagram dependency in runtime: {manifest}")
if any((source / "server/apps/server/src/core/ai/diagram").rglob("*.ts")):
    raise RuntimeError("Unexpected diagram worker in runtime")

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
    directory = runtime / "server/apps/server"
    environment = dict(os.environ, STUDY_DATABASE=str(database), STUDY_MODEL_UPDATE_NOTICES="0")
    for phase in ("fresh", "reopen"):
        start = time.monotonic()
        with ThreadPoolExecutor(max_workers=1) as reader, subprocess.Popen(
            [str(bun), "src/main.ts"], cwd=directory, env=environment,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
        ) as server:
            try:
                announcement = reader.submit(server.stdout.readline).result(timeout=60)
                elapsed = time.monotonic() - start
                ready = json.loads(announcement)
                url = urlparse(ready["url"])
                if (ready.keys() != {"url"} or url.scheme != "http" or url.hostname != "127.0.0.1"
                        or not url.port or url.path not in ("", "/") or url.username is not None or url.password is not None
                        or url.query or url.fragment):
                    raise RuntimeError(f"Invalid server readiness: {ready}")
                print(f"{phase.capitalize()} database ready in {elapsed:.3f} s", flush=True)
                # Resolve the public API from the same staged sources as the running server.
                subprocess.run([str(bun), "-", phase], cwd=directory, text=True, timeout=30, check=True,
                               input=Path(__file__).with_name("probe-runtime.ts").read_text(),
                               env=dict(environment, STUDY_PROBE_URL=ready["url"]))
                if sys.platform.startswith("linux"):
                    status = Path(f"/proc/{server.pid}/status").read_text()
                    peak = next(line for line in status.splitlines() if line.startswith("VmHWM:"))
                    print(f"Peak server RSS ({phase}): {int(peak.split()[1]) * 1024 / 1e6:.1f} MB", flush=True)
                server.stdin.close()
                extra = reader.submit(server.stdout.read).result(timeout=15)
                if server.wait(timeout=15) or extra:
                    raise RuntimeError(f"Unexpected server shutdown: exit={server.returncode}, stdout={extra!r}")
            finally:
                if server.poll() is None:
                    server.kill()
        if not database.is_file():
            raise RuntimeError("Packaged server did not create its database")
