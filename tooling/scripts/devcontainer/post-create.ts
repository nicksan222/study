/**
 * Configure the devcontainer after its host login mounts are available.
 *
 * Run once after creation, or again after changing project plugins. The image installs
 * programs; this script connects runtime credentials and configures this workspace.
 * Each setup step below corresponds to one thing a maintainer might need to change.
 */
/* oxlint-disable study/environment -- This runs before `bun install`, so @study/env is not available yet. */
import { $ } from 'bun';

type Settings = Record<string, unknown>;

function isHookGroup(value: unknown): value is { hooks: Settings[] } {
  return isRecord(value) && Array.isArray(value.hooks) && value.hooks.every(isRecord);
}

const home = Bun.env.HOME ?? '';

const repo = Bun.fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, '');

const hint = (message: string) => console.log(`hint: ${message}`);

const isRecord = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function record(value: unknown, key = 'settings'): Settings {
  if (value === undefined) return {};

  if (!isRecord(value)) throw new Error(`Expected an object for ${key}`);

  return value;
}

/** A missing or empty login mount is normal on a contributor's first start. */
async function readSettings(path: string): Promise<Settings> {
  const file = Bun.file(path);
  const text = (await file.exists()) ? await file.text() : '';

  return text.trim() === '' ? {} : record(JSON.parse(text), path);
}

// Write in place: ~/.claude.json can itself be a bind mount, so renaming a
// temporary file over it would fail or replace the wrong filesystem entry.
const writeSettings = (path: string, settings: Settings) =>
  Bun.write(path, `${JSON.stringify(settings, null, 2)}\n`);

async function run(command: string[], options: { cwd?: string; quiet?: boolean } = {}) {
  const child = Bun.spawn(command, {
    cwd: options.cwd,
    stdin: 'inherit',
    stdout: options.quiet ? 'ignore' : 'inherit',
    stderr: options.quiet ? 'ignore' : 'inherit'
  });

  return child.exited;
}

async function required(command: string[], options: { cwd?: string } = {}) {
  const exit = await run(command, options);

  if (exit !== 0) throw new Error(`${command.join(' ')} exited with status ${exit}`);
}

function portableGroups(groups: unknown[]) {
  const script = `${home}/.claude/hooks/herdr-agent-state.sh`;
  // Herdr has written the absolute path both double- and single-quoted.
  const installed = new Set([`bash "${script}" session`, `bash '${script}' session`]);
  const unique = new Map<string, unknown>();

  if (!groups.every(isHookGroup)) return groups;

  for (const group of groups) {
    for (const hook of group.hooks) {
      // Never rewrite a compound command customized by the user.
      if (typeof hook.command === 'string' && installed.has(hook.command))
        hook.command = 'bash "$HOME/.claude/hooks/herdr-agent-state.sh" session';
    }

    unique.set(JSON.stringify(group), group);
  }

  return [...unique.values()];
}

/** Make the installer-owned hook portable between host and container HOME. */
async function installHerdrHook() {
  await $`mkdir -p ${`${home}/.claude`}`.quiet();
  await required(['herdr', 'integration', 'install', 'claude']);

  const path = `${home}/.claude/settings.json`;

  if (!(await Bun.file(path).exists())) return;

  const settings = await readSettings(path);

  if (!isRecord(settings.hooks)) return;

  for (const [event, groups] of Object.entries(settings.hooks))
    if (Array.isArray(groups)) settings.hooks[event] = portableGroups(groups);

  await writeSettings(path, settings);
}

/** Allow unattended agents in this checkout, preserving other trusted paths. */
async function trustWorkspace() {
  const path = `${home}/.claude.json`;
  const settings = await readSettings(path);
  const projects = record(settings.projects, 'projects');

  projects[repo] = { ...record(projects[repo], repo), hasTrustDialogAccepted: true };
  settings.projects = projects;
  await writeSettings(path, settings);

  const credentials = Bun.file(`${home}/.claude/.credentials.json`);
  const savedLogin = (await credentials.exists()) && credentials.size > 0;

  if (!savedLogin && !Bun.env.CLAUDE_CODE_OAUTH_TOKEN)
    hint('no Claude login: run claude once and sign in; it is saved on the host');
}

/** Missing marketplaces should not prevent opening the development container. */
async function installProjectPlugins() {
  const settings = await readSettings(`${repo}/.claude/settings.json`);

  for (const marketplace of Object.values(record(settings.extraKnownMarketplaces))) {
    const source = record(record(marketplace).source);
    const location = String(source.repo ?? source.url);
    const command = ['claude', 'plugin', 'marketplace', 'add', location, '--scope', 'project'];

    if ((await run(command, { quiet: true })) !== 0)
      hint(`cannot add the plugin marketplace ${location}`);
  }

  for (const [plugin, enabled] of Object.entries(record(settings.enabledPlugins))) {
    const command = ['claude', 'plugin', 'install', plugin, '--scope', 'project'];

    if (enabled && (await run(command, { quiet: true })) !== 0)
      hint(`cannot install the plugin ${plugin}`);
  }
}

async function lines(path: string) {
  const file = Bun.file(path);
  const text = (await file.exists()) ? await file.text() : '';

  return text === '' ? [] : text.replace(/\n$/u, '').split('\n');
}

/** Include the host's exported author identity; never edit the mounted file. */
async function configureGitIdentity() {
  const identity = `${home}/.config/study-devcontainer/git-identity`;

  if (!(await Bun.file(identity).exists())) {
    hint('rebuild the devcontainer to forward the host Git author identity');

    return;
  }

  const included = await $`git config --global --get-all include.path`.nothrow().quiet();

  if (included.exitCode > 1) throw new Error('cannot read container Git configuration');

  if (!included.text().split('\n').includes(identity))
    await required(['git', 'config', '--global', '--add', 'include.path', identity]);

  for (const key of ['user.name', 'user.email']) {
    const value = await $`git config --get ${key}`.cwd(repo).nothrow().quiet();

    if (value.exitCode !== 0 || value.text().trim() === '')
      hint(`set ${key} on the host, then reopen the devcontainer`);
  }
}

/** Leave plain paths bare so an rc line written by an earlier setup still matches. */
const shellQuote = (value: string) =>
  /^[\w@%+=:,./-]+$/u.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`;

/** Read the exported login at shell startup; never save its value in shell rc. */
async function configureGithub() {
  const sourceLine = `. ${shellQuote(`${repo}/tooling/scripts/devcontainer/shell-env.sh`)}`;

  for (const name of ['.profile', '.bashrc']) {
    const existing = await lines(`${home}/${name}`);
    const wanted = existing.includes(sourceLine) ? existing : [...existing, sourceLine];

    await Bun.write(`${home}/${name}`, `${wanted.join('\n')}\n`);
  }

  // Configure this setup process too; subsequent terminals use shell-env.sh.
  const token = Bun.file(`${home}/.config/study-devcontainer/gh-token`);

  if (!Bun.env.GH_TOKEN && (await token.exists())) Bun.env.GH_TOKEN = (await token.text()).trim();

  await $`touch ${`${home}/.gitconfig`}`.quiet();

  if (Bun.env.GH_TOKEN) await required(['gh', 'auth', 'setup-git']);
  else hint('no GitHub login: run gh auth login on the host, then rebuild the container');
}

async function main() {
  await installHerdrHook();
  await trustWorkspace();
  await installProjectPlugins();
  await configureGitIdentity();
  await configureGithub();
  await required(['mise', 'run', 'setup:workspace'], { cwd: repo });

  // These commands report versions only; they do not start a model request.
  for (const tool of ['bun', 'claude', 'herdr', 'codex']) await required([tool, '--version']);
}

try {
  await main();
} catch (error) {
  console.error(
    `Container setup failed: ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
}
