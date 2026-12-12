/**
 * Runs the client journey against the native build from `tauri build --no-bundle`. Linux
 * runners have no display or session bus, so the journey runs inside Xvfb and D-Bus.
 *
 * Usage: `bun tooling/scripts/ci/desktop-journey.ts`
 */
export function journeyCommand(platform: NodeJS.Platform, root: string): string[] {
  const app = `${root}/target/devcontainer/release/study${platform === 'win32' ? '.exe' : ''}`;
  const journey = ['bun', 'run', '--cwd', 'packages/client', 'e2e:desktop', app];

  return platform === 'linux' ? ['xvfb-run', '-a', 'dbus-run-session', '--', ...journey] : journey;
}

if (import.meta.main) {
  const child = Bun.spawn(journeyCommand(process.platform, process.cwd()), {
    stdio: ['inherit', 'inherit', 'inherit']
  });

  process.exitCode = await child.exited;
}
