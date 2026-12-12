/**
 * Follow the Tauri/Vite development watcher already managed by desktop-run.
 *
 * Tauri rebuilds native changes and Vite updates React. One watcher owns that work;
 * this command starts it only if absent, then follows its log without a second build
 * loop. Ctrl+C detaches the log viewer and keeps the shared desktop/app running.
 */
const repo = Bun.fileURLToPath(new URL('../../..', import.meta.url));

const app = Bun.spawnSync(['bash', `${repo}/tooling/scripts/desktop/app.sh`], {
  cwd: repo,
  stdio: ['inherit', 'inherit', 'inherit']
});

if (app.exitCode !== 0) process.exit(app.exitCode || 1);

// Ctrl+C reaches the viewer through the terminal; this process only stays quiet.
process.on('SIGINT', () => undefined);

const viewer = Bun.spawn(['tail', '-n', '20', '-f', `${repo}/target/desktop/app.log`], {
  stdio: ['ignore', 'inherit', 'inherit']
});

await viewer.exited;
process.exit(viewer.signalCode === 'SIGINT' ? 0 : (viewer.exitCode ?? 1));
