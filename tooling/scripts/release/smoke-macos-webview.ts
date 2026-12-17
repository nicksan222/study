/**
 * Installs the macOS disk image somewhere disposable, launches Study with isolated state
 * and waits for the rendered client to report a healthy server snapshot.
 *
 * Usage: `bun tooling/scripts/release/smoke-macos-webview.ts path/to/Study.dmg`
 */
/* oxlint-disable study/environment -- CI runs this before `bun install`, so @study/env is not available yet. */
import { $ } from 'bun';

const healthy = 'WebView received a healthy server snapshot';

/** Echoes the app's output until a line reports a healthy WebView, or fails. */
async function waitForSnapshot(output: ReadableStream<Uint8Array>, timeout: number): Promise<void> {
  const reader = output.getReader();

  const decoder = new TextDecoder();

  const expired = Bun.sleep(timeout).then(() => 'expired' as const);

  let pending = '';

  try {
    for (;;) {
      const next = await Promise.race([reader.read(), expired]);

      if (next === 'expired')
        throw new Error(`Study did not report a healthy WebView within ${timeout} ms`);

      if (next.done) throw new Error('Study closed its output without a healthy WebView');

      const chunk = decoder.decode(next.value, { stream: true });

      process.stdout.write(chunk);

      const lines = (pending + chunk).split('\n');

      pending = lines.pop()!;

      if (lines.some((line) => line.trimEnd().endsWith(healthy))) return;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Launches the executable with a fresh database and kills its process group afterwards. */
export async function checkWebview(executable: string, timeout = 90_000): Promise<void> {
  // Tauri rejects macOS executable paths with symlinked ancestors (such as /var).
  const resolved = (await $`realpath ${executable}`.text()).trim();

  const temporary = (await $`mktemp -d -t study-macos-webview.XXXXXX`.text()).trim();

  const { STUDY_BUN_PATH: _bun, STUDY_SERVER_DIR: _server, ...inherited } = Bun.env;

  const app = Bun.spawn([resolved], {
    cwd: temporary,
    env: {
      ...inherited,
      STUDY_DATABASE: `${temporary}/study.sqlite`,
      STUDY_LOG: 'info',
      STUDY_MODEL_UPDATE_NOTICES: '0',
      NO_COLOR: '1'
    },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: true
  });

  try {
    // Native logs may use either stream; the check passes once either reports health.
    await Promise.any([
      waitForSnapshot(app.stdout, timeout),
      waitForSnapshot(app.stderr, timeout)
    ]).catch((error: AggregateError) => {
      throw error.errors[0];
    });
  } finally {
    // The disposable app and its private Bun server own this process group.
    try {
      process.kill(-app.pid, 'SIGKILL');
    } catch {
      // The group already exited.
    }

    await $`rm -rf ${temporary}`;
  }
}

if (import.meta.main) {
  const image = Bun.argv[2];

  if (!image) throw new Error('Usage: smoke-macos-webview.ts <Study.dmg>');

  console.log(`macOS ${(await $`sw_vers -productVersion`.text()).trim()}`);

  const install = (await $`mktemp -d -t study-macos-image.XXXXXX`.text()).trim();

  try {
    await $`mkdir ${install}/mount`;
    await $`hdiutil attach ${image} -readonly -nobrowse -mountpoint ${install}/mount -quiet`;

    try {
      await $`ditto ${install}/mount/Study.app ${install}/Study.app`;
    } finally {
      await $`hdiutil detach ${install}/mount -quiet`;
    }

    await checkWebview(`${install}/Study.app/Contents/MacOS/study`);
  } finally {
    await $`rm -rf ${install}`;
  }
}
