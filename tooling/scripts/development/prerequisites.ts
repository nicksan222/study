/**
 * Checks, before Turbo starts, that this machine has every tool `bun run check` uses, so a
 * missing one is named with its fix in seconds instead of failing a lane minutes later.
 *
 * `bun tooling/scripts/development/prerequisites.ts` installs the locked workspace dependencies,
 * then reports and exits 1 when a required tool is missing. `--install` (`bun run check:setup`)
 * installs what is missing the way CI does: the runner's apt packages, the cargo-deny release
 * pinned in `mise.toml` and the Rust toolchain from `rust-toolchain.toml`. It also starts an
 * installed but stopped Docker daemon when it runs as root, as in a container without an init
 * system.
 */
/* oxlint-disable study/environment -- this runs before `bun install`, so @study/env may not be available yet. */
import { $ } from 'bun';

import { missingCaptureFonts } from '../../../packages/client/test/e2e/harness/fonts.ts';
import { aptPackages } from '../ci/setup-runner.ts';

const root = Bun.fileURLToPath(new URL('../../../', import.meta.url));

type Check = {
  name: string;
  /** Resolves to undefined when satisfied, otherwise to what is wrong. */
  problem: () => Promise<string | undefined>;
  fix: string;
  /** Packages that `--install` adds with apt on Linux. */
  apt?: string[];
  install?: () => Promise<void>;
  /** Optional checks warn without failing: the lanes that need them fail on their own. */
  optional?: boolean;
};

const succeeds = async (command: string[]) => {
  try {
    return (await $`${command}`.cwd(root).nothrow().quiet()).exitCode === 0;
  } catch {
    return false;
  }
};

const onPath = (tool: string, install: string): Check => ({
  name: tool,
  problem: async () => (Bun.which(tool) ? undefined : 'not on PATH'),
  fix: process.platform === 'darwin' ? `brew install ${tool}` : install,
  apt: [tool]
});

/** The cargo-deny version `mise.toml` pins for the devcontainer, which CI installs too. */
export function pinnedVersion(miseToml: string, tool: string): string {
  const version = (Bun.TOML.parse(miseToml) as { tools?: Record<string, unknown> }).tools?.[tool];

  if (typeof version !== 'string') throw new Error(`mise.toml pins no ${tool} version`);

  return version;
}

/** SHA-256 of each pinned cargo-deny release archive, checked before it is unpacked. */
export const cargoDenyDigests: Readonly<Record<string, string>> = {
  '0.20.2/x86_64-unknown-linux-musl':
    '9f12ed4c49936e09b48bf862b595cde2fe64fcbd9d74dfacac6131ca824c8d5f',
  '0.20.2/aarch64-unknown-linux-musl':
    '995c82be0defc7a025cae49a2aa2644ce8245c9a3318fc4103907c6a285e8c7d',
  '0.20.2/x86_64-apple-darwin': '248da7f581724e470071990c088ffc55c811981715f4cbdb258621fb79f8b7a6',
  '0.20.2/aarch64-apple-darwin': 'fe67d82a10d8597a3549364cb733a3f9cc1bfff9031b7ae46384a9f2a72090c3'
};

/** The release archive for this machine, or undefined where only `cargo install` works. */
export function cargoDenyRelease(version: string, platform: string, arch: string) {
  const system = { linux: 'unknown-linux-musl', darwin: 'apple-darwin' }[platform];
  const cpu = { x64: 'x86_64', arm64: 'aarch64' }[arch];

  if (!system || !cpu) return undefined;

  const target = `${cpu}-${system}`;
  const name = `cargo-deny-${version}-${target}`;

  return {
    name,
    url: `https://github.com/EmbarkStudios/cargo-deny/releases/download/${version}/${name}.tar.gz`,
    sha256: cargoDenyDigests[`${version}/${target}`]
  };
}

async function installCargoDeny(version: string) {
  const bin = `${process.env.CARGO_HOME ?? `${process.env.HOME}/.cargo`}/bin`;
  const release = cargoDenyRelease(version, process.platform, process.arch);

  if (!release?.sha256) {
    await $`cargo install cargo-deny@${version} --locked`;

    return;
  }

  const response = await fetch(release.url);

  if (!response.ok) throw new Error(`Could not download ${release.url}: ${response.status}`);

  const archive = new Uint8Array(await response.arrayBuffer());
  const digest = new Bun.CryptoHasher('sha256').update(archive).digest('hex');

  if (digest !== release.sha256) throw new Error(`${release.name} has digest ${digest}`);

  const directory = (await $`mktemp -d`.text()).trim();

  try {
    await Bun.write(`${directory}/archive.tar.gz`, archive);
    await $`tar -xzf archive.tar.gz`.cwd(directory).quiet();
    await $`install -D -m 755 ${`${directory}/${release.name}/cargo-deny`} ${`${bin}/cargo-deny`}`;
  } finally {
    await $`rm -rf ${directory}`.quiet();
  }
}

/** Start an installed Docker daemon where nothing else would: root in a container. */
async function startDocker() {
  if (process.platform !== 'linux' || process.getuid?.() !== 0 || !Bun.which('dockerd')) {
    console.log('Start Docker yourself: Docker Desktop, or `sudo systemctl start docker`.');

    return;
  }

  const log = `${root}target/dockerd.log`;

  await $`mkdir -p ${`${root}target`}`;
  Bun.spawn(['setsid', 'dockerd'], {
    stdio: ['ignore', Bun.file(log), Bun.file(log)]
  }).unref();
  const deadline = Date.now() + 30_000;

  // The daemon reports nothing when it is ready, so wait for its socket to answer.
  while (!(await succeeds(['docker', 'info']))) {
    if (Date.now() > deadline) throw new Error(`dockerd did not start; see ${log}`);

    await Bun.sleep(500);
  }

  console.log(`Started dockerd; its log is ${log}.`);
}

/** Browser journeys need the Chromium build of the locked Playwright, not any installed one. */
async function missingPlaywrightBrowsers() {
  const plan = await $`bun --bun playwright install --dry-run chromium`.cwd(root).nothrow().quiet();

  if (plan.exitCode !== 0) return 'the locked Playwright cannot run';

  const locations = [...plan.stdout.toString().matchAll(/Install location:\s+(\S+)/g)].map(
    (match) => match[1] ?? ''
  );
  const present = await Promise.all(
    locations.map(
      async (location) => (await $`test -d ${location}`.nothrow().quiet()).exitCode === 0
    )
  );
  const missing = locations.filter((_, index) => !present[index]);

  return missing.length === 0 ? undefined : `${missing.join(', ')} not installed`;
}

/** Browser journeys compare against PNG baselines that a clone without Git LFS holds as pointers. */
async function pointerBaselines() {
  if (!Bun.which('git-lfs')) return 'git-lfs is not installed';

  const files = await $`git lfs ls-files`.cwd(root).nothrow().quiet();

  if (files.exitCode !== 0) return 'git lfs ls-files failed';

  // `git lfs ls-files` marks a file whose working copy is still a pointer with `-`.
  const pointers = files.stdout
    .toString()
    .split('\n')
    .filter((line) => / - /.test(line)).length;

  return pointers === 0 ? undefined : `${pointers} files are Git LFS pointers`;
}

async function pullBaselines() {
  if (!Bun.which('git-lfs')) await installApt(['git-lfs']);

  await $`git lfs install --local`.cwd(root).quiet();
  await $`git lfs pull`.cwd(root);
}

/** The devcontainer's font packages, which `fonts.conf` in the browser harness draws from. */
const fontPackages = (await Bun.file(`${root}tooling/scripts/setup/apt-packages.txt`).text())
  .split('\n')
  .filter((name) => name.startsWith('fonts-'));

export function checks(miseToml: string): Check[] {
  const denyVersion = pinnedVersion(miseToml, 'cargo-deny');

  return [
    {
      name: 'workspace dependencies',
      // A locked install takes a fraction of a second when node_modules is current, and it
      // brings a checkout whose lockfile moved (after a pull or branch switch) back in step.
      problem: async () =>
        (await succeeds(['bun', 'install', '--frozen-lockfile']))
          ? undefined
          : 'node_modules cannot be installed from bun.lock',
      fix: 'bun install --frozen-lockfile, and update bun.lock with bun install if package.json changed'
    },
    {
      name: 'Playwright Chromium',
      problem: missingPlaywrightBrowsers,
      fix: 'bun --bun playwright install chromium',
      install: async () => {
        await $`bun --bun playwright install chromium`.cwd(root);
      }
    },
    {
      name: 'screenshot baselines',
      problem: pointerBaselines,
      fix: 'install git-lfs, then `git lfs install --local && git lfs pull`',
      install: pullBaselines
    },
    ...(process.platform === 'linux'
      ? [
          {
            name: 'screenshot fonts',
            problem: async () => {
              const missing = await missingCaptureFonts();

              return missing.length === 0 ? undefined : `${missing.join(', ')} not installed`;
            },
            fix: `bun run check:setup, or sudo apt-get install ${fontPackages.join(' ')}`,
            apt: fontPackages
          }
        ]
      : []),
    {
      name: 'Rust toolchain',
      problem: async () =>
        (await succeeds(['cargo', 'clippy', '--version'])) &&
        (await succeeds(['cargo', 'fmt', '--version']))
          ? undefined
          : 'cargo, clippy or rustfmt from rust-toolchain.toml is missing',
      fix: 'install rustup, then `rustup toolchain install`',
      install: async () => {
        await $`rustup toolchain install`.cwd(root);
      }
    },
    {
      name: `cargo-deny ${denyVersion}`,
      problem: async () => {
        const output = await $`cargo deny --version`.cwd(root).nothrow().quiet();

        if (output.exitCode !== 0) return 'not installed';

        const found = output.stdout.toString().trim();

        return found === `cargo-deny ${denyVersion}` ? undefined : `found ${found}`;
      },
      fix: `bun run check:setup, or cargo install cargo-deny@${denyVersion} --locked`,
      install: () => installCargoDeny(denyVersion)
    },
    onPath('shellcheck', 'sudo apt-get install shellcheck'),
    onPath('minisign', 'sudo apt-get install minisign'),
    onPath('python3', 'sudo apt-get install python3'),
    ...(process.platform === 'linux'
      ? [
          {
            name: 'GTK3, WebKitGTK 4.1 and libsoup 3 development libraries',
            problem: async () =>
              (await succeeds([
                'pkg-config',
                '--exists',
                'gtk+-3.0',
                'webkit2gtk-4.1',
                'libsoup-3.0',
                'ayatana-appindicator3-0.1',
                'librsvg-2.0',
                'alsa'
              ]))
                ? undefined
                : 'pkg-config cannot find them',
            fix: 'bun run check:setup, or bash tooling/scripts/setup/system.sh',
            apt: aptPackages()
          }
        ]
      : []),
    {
      name: 'Docker daemon',
      problem: async () =>
        !Bun.which('docker')
          ? 'Docker is not installed'
          : (await succeeds(['docker', 'info']))
            ? undefined
            : 'the daemon is not reachable',
      fix: 'start Docker; @study/server#integrations builds its image with it and fails without it',
      install: startDocker,
      optional: true
    }
  ];
}

async function installApt(packages: string[]) {
  if (process.platform !== 'linux' || !Bun.which('apt-get'))
    throw new Error(`Install with your package manager: ${packages.join(' ')}`);

  const apt = [
    ...(process.getuid?.() === 0 ? [] : ['sudo']),
    'apt-get',
    '-o',
    'Acquire::Retries=3'
  ];

  await $`${apt} update`;
  await $`${apt} install -y --no-install-recommends ${packages}`.env({
    ...process.env,
    DEBIAN_FRONTEND: 'noninteractive'
  });
}

async function report(list: Check[]) {
  const problems = await Promise.all(list.map((check) => check.problem()));

  return list.flatMap((check, index) => {
    const problem = problems[index];

    return problem === undefined ? [] : [{ check, problem }];
  });
}

if (import.meta.main) {
  const list = checks(await Bun.file(`${root}mise.toml`).text());
  const install = process.argv.includes('--install');
  let failing = await report(list);

  if (install && failing.length > 0) {
    const apt = [...new Set(failing.flatMap(({ check }) => check.apt ?? []))];

    if (apt.length > 0) await installApt(apt);

    for (const { check } of failing.filter(({ check }) => !check.apt)) await check.install?.();

    failing = await report(list);
  }

  for (const { check, problem } of failing)
    console.error(
      `${check.optional ? 'warning' : 'missing'}: ${check.name}: ${problem}. Fix: ${check.fix}`
    );

  const required = failing.filter(({ check }) => !check.optional);

  if (required.length > 0) {
    console.error(
      install
        ? 'Some prerequisites could not be installed; see above.'
        : 'Run `bun run check:setup` to install the missing tools as CI does, then run the check again.'
    );
    process.exitCode = 1;
  } else if (install) console.log('Every prerequisite of `bun run check` is installed.');
}
