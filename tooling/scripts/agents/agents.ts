/**
 * Manage Study's project-wide Herdr team.
 *
 * Lifecycle: validate configuration and selectors, check provider login, lock the named
 * session, reuse or create the owned workspace, start only missing roles, then release
 * the lock before attaching. Plugin actions additionally prove their socket and workspace.
 */
import { inheritedEnvironment } from '@study/env';
import { $ } from 'bun';

import { openLockFile } from '../development/file-lock.ts';

/** The effort levels each harness accepts ('-' keeps its default). */
const efforts = {
  claude: new Set(['low', 'medium', 'high', 'xhigh', 'max']),
  codex: new Set(['minimal', 'low', 'medium', 'high', 'xhigh'])
};

type Harness = keyof typeof efforts;

const commands = ['up', 'reset', 'down', 'doctor', 'list'] as const;

type Command = (typeof commands)[number];

export interface Options {
  command: Command;
  session: string | null;
  plugin: boolean;
  roles: string[];
  fresh: boolean;
  noAttach: boolean;
  dryRun: boolean;
}

/** Everything the launcher takes from its surroundings, so tests can stand in for them. */
export interface Host {
  repo: string;
  env: Record<string, string | undefined>;
  inContainer(): Promise<boolean>;
  print(line: string): void;
  warn(line: string): void;
  /** Hands the terminal to Herdr and resolves with its exit status. */
  attach(command: string[]): Promise<number>;
}

class LauncherError extends Error {
  readonly code: number;

  constructor(message: string, code = 2) {
    super(message);
    this.code = code;
  }
}

class UsageError extends Error {}

interface Kind {
  harness: Harness;
  model: string;
  effort: string;
}

interface Team {
  workspaceId: string;
  owned: Set<string>;
}

interface CallResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Follows `path` through decoded TOML or JSON; a missing step is invalid launcher data. */
function at(value: unknown, ...path: string[]): unknown {
  let current = value;

  for (const key of path) {
    if (!isObject(current) || !(key in current)) throw new TypeError(`missing '${key}'`);

    current = current[key];
  }

  return current;
}

function text(value: unknown, name: string) {
  if (typeof value !== 'string') throw new TypeError(`${name} must be a string`);

  return value;
}

function list(value: unknown, name: string) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be a list`);

  return value as unknown[];
}

function table(value: unknown, name: string) {
  if (!isObject(value)) throw new TypeError(`${name} must be a table`);

  return value;
}

const optionalText = (value: unknown, key: string) => {
  const found = isObject(value) ? value[key] : undefined;

  return typeof found === 'string' ? found : undefined;
};

const isHarness = (value: unknown): value is Harness =>
  typeof value === 'string' && Object.hasOwn(efforts, value);

/** Reads one work kind, rejecting an unknown harness, model or effort. */
function readKind(kinds: Record<string, unknown>, work: string): Kind {
  const settings = Object.hasOwn(kinds, work) ? kinds[work] : undefined;
  const harness = isObject(settings) ? settings.harness : undefined;

  if (!isObject(settings) || !isHarness(harness))
    throw new LauncherError(`invalid work settings: ${work}`);

  const { model, effort } = settings;

  if (typeof model !== 'string' || model === '')
    throw new LauncherError(`invalid model for work kind: ${work}`);

  if (typeof effort !== 'string' || (effort !== '-' && !efforts[harness].has(effort)))
    throw new LauncherError(`invalid effort for work kind ${work}: ${String(effort)}`);

  return { harness, model, effort };
}

/** The provider arguments that give a role its model, effort and unattended permissions. */
function providerArguments({ harness, model, effort }: Kind, prompt: string) {
  const claude = harness === 'claude';
  const base = claude
    ? [
        '--append-system-prompt-file',
        prompt,
        '--dangerously-skip-permissions',
        '--settings',
        '{"skipDangerousModePermissionPrompt":true}',
        '--disallowedTools',
        'Agent,Workflow'
      ]
    : ['--dangerously-bypass-approvals-and-sandbox'];
  const chosenModel = model === '-' ? [] : ['--model', model];
  const effortFlag = claude ? ['--effort', effort] : ['-c', `model_reasoning_effort="${effort}"`];

  return [...base, ...chosenModel, ...(effort === '-' ? [] : effortFlag)];
}

/** Owns configuration, current transport, private state, and its mutation lock. */
export class Fleet {
  session: string;
  readonly state: string;
  private readonly team: string;
  private readonly herdrBin: string;
  private readonly env: Record<string, string | undefined>;
  private readonly workspace: string;
  private readonly maximum: unknown;
  private readonly reviewr: string;
  private readonly defaults: string[];
  private readonly roles: Record<string, string>;
  private readonly kinds: Record<string, unknown>;
  private held: ReturnType<typeof openLockFile>;

  private constructor(
    private readonly options: Options,
    private readonly host: Host,
    config: unknown,
    pluginSession: string | undefined
  ) {
    this.team = `${host.repo}/.agents/team`;
    this.env = { ...host.env };
    this.herdrBin = host.env.HERDR_BIN_PATH ?? 'herdr';
    this.session = pluginSession ?? options.session ?? text(at(config, 'session'), 'session');
    this.workspace = text(at(config, 'workspace'), 'workspace');
    this.maximum = at(config, 'max_agents');
    this.reviewr = text(at(config, 'reviewr'), 'reviewr');
    this.defaults = list(at(config, 'default_agents'), 'default_agents').map((role) =>
      text(role, 'default agent')
    );
    this.kinds = table(at(config, 'kinds'), 'kinds');
    this.roles = Object.fromEntries(
      Object.entries(table(at(config, 'roles'), 'roles')).map(([role, work]) => [
        role,
        text(work, `role ${role}`)
      ])
    );
    this.state = `${host.repo}/target/agents/${this.session}`;
  }

  static async load(options: Options, host: Host) {
    const config: unknown = Bun.TOML.parse(
      await Bun.file(`${host.repo}/.agents/team/fleet.toml`).text()
    );
    const pluginSession = options.plugin ? await pluginContext(options, host) : undefined;
    const fleet = new Fleet(options, host, config, pluginSession);

    await fleet.validate();

    return fleet;
  }

  /** Rejects invalid configuration and selectors before any Herdr mutation. */
  private async validate() {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(this.session))
      throw new LauncherError('invalid session name');

    if (!Number.isInteger(this.maximum) || this.cap < 1)
      throw new LauncherError('max_agents must be positive');

    this.validateDefaults();

    for (const [role, work] of Object.entries(this.roles)) await this.validateRole(role, work);

    this.validateSelectors();
  }

  private get cap() {
    return this.maximum as number;
  }

  private validateDefaults() {
    if (this.defaults.length === 0) throw new LauncherError('default_agents must not be empty');

    if (new Set(this.defaults).size !== this.defaults.length)
      throw new LauncherError('default_agents contains a duplicate role');

    const unknown = this.defaults.filter((role) => !Object.hasOwn(this.roles, role)).sort();

    if (unknown.length > 0) throw new LauncherError(`unknown default agent: ${unknown[0]}`);
  }

  private async validateRole(role: string, work: string) {
    if (!/^[a-z][a-z0-9-]*$/u.test(role)) throw new LauncherError(`invalid role: ${role}`);

    if (!(await Bun.file(`${this.team}/roles/${role}.md`).exists()))
      throw new LauncherError(`missing role: ${role}`);

    readKind(this.kinds, work);
  }

  private validateSelectors() {
    const { command, roles, fresh, plugin } = this.options;
    const unknown = roles
      .filter((role) => role !== 'team' && !Object.hasOwn(this.roles, role))
      .sort();

    if (unknown.length > 0)
      throw new LauncherError(`unknown agent: ${unknown[0]} (see list for configured roles)`);

    if (command === 'reset' && roles.length > 0)
      throw new LauncherError('reset always replaces the whole team; omit role selectors');

    if (fresh && roles.length > 0)
      throw new LauncherError('--fresh restarts the whole team; omit agent selectors');

    if (plugin && !['up', 'reset', 'down'].includes(command))
      throw new LauncherError('plugin mode supports only up, reset or down');
  }

  /** Uses the selected transport; protocol JSON stays out of human-facing output. */
  private herdr(args: string[], check = true) {
    const transport = this.options.plugin ? [] : ['--session', this.session];

    return call([this.herdrBin, ...transport, ...args], { env: this.env, capture: true, check });
  }

  private async herdrJson(...args: string[]): Promise<unknown> {
    return JSON.parse((await this.herdr(args)).stdout);
  }

  private selectedRoles() {
    const chosen = this.options.roles.length > 0 ? this.options.roles : this.defaults;
    const names = new Set(chosen.includes('team') ? [...chosen, ...this.defaults] : chosen);

    return Object.entries(this.roles).filter(([role]) => names.has(role));
  }

  private async validateContainer() {
    if (!(await this.host.inContainer()))
      throw new LauncherError('run inside the devcontainer (never on the host)');

    const target = `${this.host.repo}/target/devcontainer`;

    if ((this.env.CARGO_TARGET_DIR ?? target) !== target)
      throw new LauncherError('use target/devcontainer as CARGO_TARGET_DIR');

    this.env.CARGO_TARGET_DIR = target;
  }

  private requireTool(tool: string) {
    if (!Bun.which(tool, { PATH: this.env.PATH ?? '' }))
      throw new LauncherError(`missing ${tool}: rebuild the devcontainer`);
  }

  /** Checks tools and subscription login without making a model request. */
  async doctor() {
    await this.validateContainer();

    for (const tool of [this.herdrBin, 'bun', 'cargo', 'rust-analyzer']) this.requireTool(tool);

    const providers = new Set(
      this.selectedRoles().map(([, work]) => readKind(this.kinds, work).harness)
    );

    for (const provider of providers) {
      this.requireTool(provider);
      await call([provider, '--version'], { env: this.env });

      if (provider === 'claude') await this.checkClaudeLogin();
      else await call(['codex', 'login', 'status'], { env: this.env });
    }

    this.host.print(`Container ready; Cargo target: ${this.env.CARGO_TARGET_DIR}`);
  }

  private async checkClaudeLogin() {
    if (this.env.ANTHROPIC_API_KEY || this.env.ANTHROPIC_AUTH_TOKEN)
      throw new LauncherError('unset API credentials to use your Claude subscription');

    const result = await call(['claude', 'auth', 'status'], {
      env: this.env,
      capture: true,
      check: false
    });

    if (result.exitCode !== 0)
      throw new LauncherError('Claude is not signed in: run claude auth login');

    const auth = table(JSON.parse(result.stdout), 'Claude auth status');
    const subscription = ['claude.ai', 'oauth_token'].includes(String(auth.authMethod));

    if (!auth.loggedIn || !subscription)
      throw new LauncherError('Claude must use a subscription login');

    this.host.print('Claude subscription login found (no model request made).');
  }

  /** Takes the private, per-session mutation lock without waiting. */
  async lock() {
    await call(['sh', '-c', 'umask 077 && mkdir -p "$1"', 'sh', `${this.state}/reports`], {
      env: this.env
    });

    const lock = openLockFile(`${this.state}/launcher.lock`, 0o600);

    if (!lock) throw new LauncherError(`cannot open ${this.state}/launcher.lock`, 1);

    if (!lock.tryLock()) {
      lock.close();

      throw new LauncherError(`another launcher is changing session ${this.session}`);
    }

    this.held = lock;
  }

  unlock() {
    this.held?.close();
    this.held = undefined;
  }

  /** Recognizes Herdr's first status line while allowing its metadata lines. */
  private async serverRunning() {
    const response = await this.herdr(['status', 'server'], false);

    return response.exitCode === 0 && response.stdout.split('\n').includes('status: running');
  }

  private async ensureServer() {
    if (await this.serverRunning()) return;

    // Remove nested-agent markers while preserving subscription OAuth credentials.
    const markers = new Set([
      'CLAUDECODE',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_CHILD_SESSION',
      'CLAUDE_CODE_EFFORT_LEVEL'
    ]);
    const environment = Object.fromEntries(
      Object.entries(this.env).filter(([key]) => !key.startsWith('HERDR_') && !markers.has(key))
    );

    Bun.spawn([this.herdrBin, '--session', this.session, 'server'], {
      env: environment,
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
      detached: true
    }).unref();

    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (await this.serverRunning()) return;

      await Bun.sleep(100);
    }

    throw new LauncherError('Herdr server did not start');
  }

  private async workspaceId() {
    const items = list(await this.herdrJson('workspace', 'list').then(workspaces), 'workspaces');
    const found = items.filter((item) => optionalText(item, 'label') === this.workspace);

    if (found.length > 1)
      throw new LauncherError('duplicate team workspaces; resolve them in Herdr first');

    return found.length === 1 ? text(at(found[0], 'workspace_id'), 'workspace_id') : '';
  }

  private async agents() {
    return list(at(await this.herdrJson('agent', 'list'), 'result', 'agents'), 'agents');
  }

  private guardWorkspace(workspaceId: string) {
    if (!this.options.plugin) return;

    if (!workspaceId || workspaceId !== this.env.HERDR_WORKSPACE_ID)
      throw new LauncherError('plugin action did not originate in the Study team workspace');
  }

  private async writePrompt(role: string) {
    const prompt = `${this.state}/${role}.md`;

    try {
      const teamBrief = await Bun.file(`${this.team}/team.md`).text();
      const roleBrief = await Bun.file(`${this.team}/roles/${role}.md`).text();
      const handoff =
        `\nHerdr session: ${this.session}. ` +
        `Use herdr --session ${this.session} for every message.\n` +
        `Handoff: ${this.state}/task.md (lead owns it; keep it brief).\n` +
        `Reports: ${this.state}/reports (one <role>-<topic>.md per report).\n`;

      await Bun.write(prompt, teamBrief + roleBrief + handoff);
      await $`chmod 600 ${prompt}`.quiet();

      return { prompt, brief: teamBrief + roleBrief + handoff };
    } catch (error) {
      throw new LauncherError(error instanceof Error ? error.message : String(error), 1);
    }
  }

  /** Writes one private role brief, then starts its provider in a new pane. */
  private async startRole(role: string, work: string, pane: string) {
    const settings = readKind(this.kinds, work);
    const { prompt, brief } = await this.writePrompt(role);
    const start = ['agent', 'start', role, '--kind', settings.harness, '--pane', pane];

    await this.herdr([
      ...start,
      '--timeout',
      '60000',
      '--',
      ...providerArguments(settings, prompt)
    ]);

    if (settings.harness === 'codex') await this.herdr(['agent', 'prompt', role, brief]);

    this.host.print(`Started ${role}: ${settings.harness} ${settings.model} (${settings.effort}).`);
  }

  /** The owned workspace and its agents; reset and fresh close it and start from nothing. */
  private async currentTeam(requested: Set<string>, reset: boolean): Promise<Team> {
    const workspaceId = await this.workspaceId();
    const agents = await this.agents();
    const elsewhere = agents.find(
      (agent) =>
        requested.has(optionalText(agent, 'name') ?? '') &&
        optionalText(agent, 'workspace_id') !== workspaceId
    );

    if (elsewhere)
      throw new LauncherError(`${optionalText(elsewhere, 'name')} belongs to another workspace`);

    this.guardWorkspace(workspaceId);

    if (!this.options.fresh && !reset) {
      const owned = agents
        .filter((agent) => optionalText(agent, 'workspace_id') === workspaceId)
        .map((agent) => text(at(agent, 'name'), 'agent name'));

      return { workspaceId, owned: new Set(owned) };
    }

    if (workspaceId) await this.herdr(['workspace', 'close', workspaceId]);

    if (reset) await $`rm -f ${this.state}/task.md`.quiet();

    return { workspaceId: '', owned: new Set() };
  }

  /** Opens the pane for one role: the team workspace's first tab, or a further tab in it. */
  private async openPane(team: Team, role: string) {
    const cwd = ['--cwd', this.host.repo];

    if (team.workspaceId) {
      const created = await this.herdrJson(
        'tab',
        'create',
        '--workspace',
        team.workspaceId,
        ...cwd,
        '--label',
        role,
        '--no-focus'
      );

      return { pane: text(at(created, 'result', 'root_pane', 'pane_id'), 'pane_id') };
    }

    const created = at(
      await this.herdrJson('workspace', 'create', ...cwd, '--label', this.workspace, '--no-focus'),
      'result'
    );

    team.workspaceId = text(at(created, 'workspace', 'workspace_id'), 'workspace_id');

    return {
      pane: text(at(created, 'root_pane', 'pane_id'), 'pane_id'),
      firstTab: text(at(created, 'tab', 'tab_id'), 'tab_id')
    };
  }

  private async startInPane(role: string, work: string, pane: string, firstTab?: string) {
    try {
      if (firstTab) await this.herdr(['tab', 'rename', firstTab, role]);

      await this.startRole(role, work, pane);
    } catch (error) {
      const cleanup = await this.herdr(['pane', 'close', pane], false).catch(() => undefined);
      const outcome =
        cleanup?.exitCode === 0 ? 'removed its new pane' : `could not close pane ${pane}`;

      this.host.warn(`failed to start ${role}; ${outcome}`);

      throw error;
    }

    if (role !== 'lead') return;

    await this.herdr(['agent', 'focus', 'lead']);

    const panel = ['plugin', 'action', 'invoke', 'open', '--plugin', this.reviewr];

    if ((await this.herdr(panel, false)).exitCode !== 0)
      this.host.print('reviewr unavailable; run setup.');
  }

  /** Starts the selected roles that are missing and reports whether a workspace was created. */
  private async startMissing(selected: [string, string][], team: Team) {
    let first = false;

    for (const [role, work] of selected) {
      if (team.owned.has(role)) {
        this.host.print(`${role} already present; keeping its conversation.`);
        continue;
      }

      const opened = await this.openPane(team, role);

      first ||= opened.firstTab !== undefined;
      await this.startInPane(role, work, opened.pane, opened.firstTab);
    }

    return first;
  }

  /** Starts missing roles, or replaces every conversation for reset/fresh. */
  async up(reset = false) {
    const selected = this.selectedRoles();

    if (selected.length === 0) throw new LauncherError('no agents selected');

    if (selected.length > this.cap)
      throw new LauncherError(`request exceeds max_agents=${this.cap}`);

    if (this.options.dryRun) return this.roster(selected);

    await this.doctor();
    await this.lock();
    await this.ensureServer();

    const requested = new Set(selected.map(([role]) => role));
    const team = await this.currentTeam(requested, reset);

    // Count the union so several incremental starts cannot bypass the team cap.
    if (new Set([...team.owned, ...requested]).size > this.cap)
      throw new LauncherError(`team would exceed MAX_AGENTS=${this.cap}`);

    await this.herdr(['plugin', 'link', this.team]);

    const first = await this.startMissing(selected, team);

    await this.herdr(['workspace', 'focus', team.workspaceId]);

    if (requested.has('lead')) await this.herdr(['agent', 'focus', 'lead']);

    if (first)
      this.host.print(
        reset
          ? 'New conversations started with no prior handoff.'
          : 'New conversations: the lead can recover the task from its handoff.'
      );

    // Attaching can last for hours; never retain the mutation lock in the UI.
    this.unlock();

    if (this.options.noAttach) return 0;

    return this.host.attach([this.herdrBin, '--session', this.session]);
  }

  /** Closes owned panes or the complete owned workspace. */
  async down() {
    await this.validateContainer();
    await this.lock();

    if (!(await this.serverRunning())) return this.host.print('No team is running.');

    const workspaceId = await this.workspaceId();

    if (!workspaceId) return this.host.print('No team workspace is open.');

    this.guardWorkspace(workspaceId);

    if (this.options.roles.length === 0) {
      await this.herdr(['workspace', 'close', workspaceId]);

      return this.host.print(`Closed ${this.workspace} in ${this.session}.`);
    }

    const selected = new Set(this.selectedRoles().map(([role]) => role));
    const owned = (await this.agents()).filter(
      (agent) =>
        selected.has(optionalText(agent, 'name') ?? '') &&
        optionalText(agent, 'workspace_id') === workspaceId
    );

    for (const agent of owned)
      await this.herdr(['pane', 'close', text(at(agent, 'pane_id'), 'pane_id')]);
  }

  roster(items: [string, string][] = Object.entries(this.roles)) {
    this.host.print(
      `Session: ${this.session} | workspace: ${this.workspace} | maximum agents: ${this.cap}`
    );

    for (const [role, work] of items) {
      const { harness, model, effort } = readKind(this.kinds, work);

      this.host.print(`${role.padEnd(17)} ${harness.padEnd(8)} ${model.padEnd(24)} ${effort}`);
    }

    return 0;
  }
}

const workspaces = (response: unknown) => at(response, 'result', 'workspaces');

/** Runs one argv command without involving a shell. */
async function call(
  args: string[],
  { env, capture = false, check = true }: { env: Host['env']; capture?: boolean; check?: boolean }
): Promise<CallResult> {
  const stream = capture ? 'pipe' : 'inherit';
  const child = Bun.spawn(args, { env, stdin: 'inherit', stdout: stream, stderr: stream });
  const [stdout, stderr, exitCode] = await Promise.all([
    capture ? new Response(child.stdout as ReadableStream).text() : '',
    capture ? new Response(child.stderr as ReadableStream).text() : '',
    child.exited
  ]);

  if (check && exitCode !== 0) {
    if (stderr) await Bun.write(Bun.stderr, stderr);

    throw new LauncherError(`command failed: ${args[0]}`, exitCode);
  }

  return { exitCode, stdout, stderr };
}

/** Binds a menu action to the session socket and workspace that invoked it. */
async function pluginContext({ command }: Options, { env }: Host) {
  const expected = command === 'down' ? 'stop' : command;
  const action = (env.HERDR_PLUGIN_ACTION_ID ?? '').split('.').at(-1) ?? '';

  if (env.HERDR_PLUGIN_ID !== 'study.team')
    throw new LauncherError('plugin action is not study.team');

  if (action !== expected) throw new LauncherError(`plugin action ${action} cannot run ${command}`);

  if (!env.HERDR_SOCKET_PATH || !env.HERDR_WORKSPACE_ID)
    throw new LauncherError('plugin action has no workspace transport context');

  const herdr = env.HERDR_BIN_PATH ?? 'herdr';
  const status = await call([herdr, 'status', '--json'], { env, capture: true });

  return pluginSession(table(JSON.parse(status.stdout), 'Herdr status'), env.HERDR_SOCKET_PATH);
}

function pluginSession(status: Record<string, unknown>, socket: string) {
  if (optionalText(status.server, 'socket') !== socket)
    throw new LauncherError('plugin socket does not match the active Herdr session');

  const session = optionalText(status.server, 'session') || optionalText(status.client, 'session');

  if (!session) throw new LauncherError('Herdr did not report the plugin session name');

  return session;
}

const switches: Record<string, { key: 'plugin' | 'fresh' | 'noAttach' | 'dryRun'; on: Command[] }> =
  {
    '--plugin': { key: 'plugin', on: [...commands] },
    '--no-attach': { key: 'noAttach', on: ['up', 'reset'] },
    '--dry-run': { key: 'dryRun', on: ['up', 'reset'] },
    '--fresh': { key: 'fresh', on: ['up'] }
  };

/** Applies one argument and reports how many it consumed. */
function applyArgument(options: Options, argument: string, value: string | undefined) {
  if (argument === '--session') {
    if (value === undefined) throw new UsageError('argument --session: expected one argument');

    options.session = value;

    return 2;
  }

  const flag = Object.hasOwn(switches, argument) ? switches[argument] : undefined;

  if (flag?.on.includes(options.command)) options[flag.key] = true;
  else if (argument.startsWith('--')) throw new UsageError(`unrecognized argument: ${argument}`);
  else options.roles.push(argument);

  return 1;
}

export function parseArguments(argv: string[]): Options {
  const [command, ...rest] = argv;

  if (!commands.includes(command as Command))
    throw new UsageError(`command must be one of: ${commands.join(', ')}`);

  const options: Options = {
    command: command as Command,
    session: null,
    plugin: false,
    roles: [],
    fresh: false,
    noAttach: false,
    dryRun: false
  };
  const args = rest.flatMap((argument) =>
    argument.startsWith('--session=') ? ['--session', argument.slice(10)] : [argument]
  );

  for (let index = 0; index < args.length;)
    index += applyArgument(options, args[index] ?? '', args[index + 1]);

  return options;
}

const exists = (path: string) => Bun.file(path).exists();

function systemHost(): Host {
  return {
    repo: Bun.fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, ''),
    env: inheritedEnvironment(),
    inContainer: async () => (await exists('/.dockerenv')) || (await exists('/run/.containerenv')),
    print: (line) => console.log(line),
    warn: (line) => console.error(line),
    attach: (command) =>
      Bun.spawn(command, { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' }).exited
  };
}

async function run(fleet: Fleet, command: Command) {
  if (command === 'up' || command === 'reset') return fleet.up(command === 'reset');

  if (command === 'down') await fleet.down();
  else if (command === 'doctor') await fleet.doctor();
  else fleet.roster();

  return 0;
}

/** Runs one launcher command and returns its exit status. */
export async function main(argv: string[], host: Host) {
  try {
    const options = parseArguments(argv);
    const fleet = await Fleet.load(options, host);

    try {
      return await run(fleet, options.command);
    } finally {
      fleet.unlock();
    }
  } catch (error) {
    if (error instanceof UsageError) {
      host.warn(
        'usage: agents.ts {up,reset,down,doctor,list} [--session SESSION] [--no-attach] [--dry-run] [--fresh] [roles ...]'
      );
      host.warn(error.message);
    } else if (error instanceof LauncherError) host.warn(error.message);
    else host.warn(`invalid launcher data: ${error instanceof Error ? error.message : error}`);

    return error instanceof LauncherError ? error.code : 2;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2), systemHost()));
