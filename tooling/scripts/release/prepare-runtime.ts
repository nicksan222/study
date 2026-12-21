/** Stages the private server, its production dependencies, initial database and native Bun runtime. */
import { $ } from 'bun';

import { releaseValues } from './release-values.ts';

if (!process.versions.bun) throw new Error('Run through bun run desktop:runtime');

$.throws(true);

const root = Bun.fileURLToPath(new URL('../../../', import.meta.url));

const output = `${root}target/desktop-runtime`;

const server = `${output}/server`;

const licenses = `${output}/licenses`;

await $`rm -rf ${output}`;
await $`mkdir -p ${server} ${licenses}`;

for (const file of ['NOTICE', 'LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-T3CODE'])
  await Bun.write(`${licenses}/${file}`, Bun.file(`${root}.github/${file}`));

for (const file of ['package.json', 'bun.lock', 'bunfig.toml'])
  await Bun.write(`${server}/${file}`, Bun.file(`${root}${file}`));

// Keep workspace resolution, the lockfile and the linker intact while installing only server dependencies.
const workspaces = new Map<string, string>();

const manifests = [
  'apps/*/package.json',
  'packages/*/package.json',
  'tooling/package.json'
].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(root)]);

for (const manifest of manifests) {
  const { name } = (await Bun.file(`${root}${manifest}`).json()) as { name: string };

  workspaces.set(name, manifest.slice(0, -'/package.json'.length));
  await Bun.write(`${server}/${manifest}`, Bun.file(`${root}${manifest}`));
}

for (const path of [
  'packages/server/src',
  'packages/server/tsconfig.json',
  'tooling/typescript/server.json',
  'packages/env/src',
  'packages/localization/src',
  'packages/theme/src'
]) {
  const target = `${server}/${path}`;

  await $`mkdir -p ${target.slice(0, target.lastIndexOf('/'))}`;
  await $`cp -R ${root}${path} ${target}`;
}

// An installed app's server inherits only the environment the app was opened with, so the release
// carries the build's values of the variables the server lists, such as the public OAuth clients of
// library sync. A variable the build leaves unset or empty stays unset.
const release = `${server}/packages/server/src/core/config/bun/release-environment.json`;

await Bun.write(release, JSON.stringify(releaseValues(await Bun.file(release).json())));

// The desktop host runs `bun src/main.ts` from the staged server package directory.
if (!(await Bun.file(`${server}/packages/server/src/main.ts`).exists()))
  throw new Error('Server entry packages/server/src/main.ts was not staged');

await $`${process.execPath} install --production --frozen-lockfile --ignore-scripts --filter @study/server ${
  process.platform === 'linux' ? ['--libc', 'glibc'] : []
}`.cwd(server);

// Tauri does not retain workspace symlinks. Bun can load their TypeScript sources
// from real package directories, so materialize each installed workspace before bundling.
for (const [name, directory] of workspaces) {
  const link = `${server}/node_modules/${name}`;

  if (!(await Bun.file(`${link}/package.json`).exists())) continue;

  await $`rm -rf ${link}`;

  if (name !== '@study/server') await $`cp -R ${server}/${directory} ${link}`;
}

const bun = `${output}/${process.platform === 'win32' ? 'bun.exe' : 'bun'}`;

await Bun.write(bun, Bun.file(process.execPath));

if (process.platform !== 'win32') await $`chmod 755 ${bun}`;

if (process.platform === 'darwin') {
  const prefix = (await $`brew --prefix sqlite`.text()).trim();

  await Bun.write(`${output}/libsqlite3.dylib`, Bun.file(`${prefix}/lib/libsqlite3.dylib`));
}

// Build a fresh, user-independent database with the same migrator and SQLite as the server.
// First launch copies it before opening the writable file and checking pending migrations.
const database = 'drizzle/initial.sqlite';

const initialize = `
  import { Db } from './src/core/database/bun/db.ts';
  const database = await Db.open(${JSON.stringify(database)});
  database.exec('PRAGMA journal_mode = DELETE');
  database.close();
`;

await $`${bun} -e ${initialize}`.cwd(`${server}/packages/server`);

if (process.platform !== 'win32') await $`chmod 644 ${server}/packages/server/${database}`;
