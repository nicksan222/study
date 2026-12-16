/**
 * Installs what the package scripts need straight on a Linux GitHub runner: the build subset
 * of the devcontainer's apt packages, the pinned ELF patcher and, unless dependencies should
 * be optimized, a Cargo profile that builds them unoptimized.
 *
 * Usage: `PACKAGES='xvfb xauth' OPTIMIZE_DEPENDENCIES=false bun tooling/scripts/ci/setup-runner.ts`
 */
/* oxlint-disable study/environment -- CI runs this before `bun install`, so @study/env is not available yet. */
import { $ } from 'bun';

import { appendCommandFile, keyValueLines } from './actions';

/** A subset of `tooling/scripts/setup/apt-packages.txt`, which the Dockerfile installs. */
export const buildPackages = [
  'pkg-config',
  'libfontconfig-dev',
  'libwayland-dev',
  'libxkbcommon-x11-dev',
  'libx11-xcb-dev',
  'libssl-dev',
  'libzstd-dev',
  'libasound2-dev',
  'libgtk-3-dev',
  'libwebkit2gtk-4.1-dev',
  'libayatana-appindicator3-dev',
  'librsvg2-dev',
  'libsoup-3.0-dev',
  'libdbus-1-dev',
  'dbus-x11',
  'shellcheck',
  'sway'
];

export function aptPackages(extra = ''): string[] {
  return [...buildPackages, ...extra.split(/\s+/).filter(Boolean)];
}

/** Checks and tests run no model, and unoptimized dependencies compile several times faster. */
export const unoptimizedDependencies = '[profile.dev.package."*"]\nopt-level = 0\n';

if (import.meta.main) {
  const apt = ['sudo', 'apt-get', '-o', 'Acquire::Retries=3'];

  await $`${apt} update -o APT::Update::Error-Mode=any`;
  await $`${apt} install -y --no-install-recommends ${aptPackages(Bun.env.PACKAGES)}`;

  const patchelf = `${Bun.env.RUNNER_TEMP ?? '/tmp'}/study-patchelf`;

  await $`bash tooling/scripts/devcontainer/install-patchelf.sh ${patchelf}`;
  await appendCommandFile(
    Bun.env.GITHUB_ENV,
    keyValueLines({ PATCHELF: `${patchelf}/bin/patchelf` })
  );

  if (Bun.env.OPTIMIZE_DEPENDENCIES === 'false') {
    // Bun.write creates ~/.cargo when the runner has none yet.
    await appendCommandFile(`${Bun.env.HOME}/.cargo/config.toml`, unoptimizedDependencies);
  }
}
