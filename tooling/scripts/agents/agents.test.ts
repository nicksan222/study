import { optionalEnvironment } from '@study/env';
import { test } from '@study/tooling/testing/unit';
import type { UnitTestContext } from '@study/tooling/testing/unit';
/** Drive the launcher against an isolated checkout and a recording fake Herdr. */
import { $ } from 'bun';

import { Fleet, main, parseArguments } from './agents.ts';
import type { Host } from './agents.ts';

type Fixtures = Pick<UnitTestContext, 'temporaryDirectory'>;

const fleetToml = (extra = '') => `session = "study"
workspace = "study-team"
max_agents = 3
reviewr = "example.reviewr"
default_agents = ["lead", "developer"]

[kinds.build]
harness = "claude"
model = "build-model"
effort = "medium"

[kinds.reasoning]
harness = "claude"
model = "-"
effort = "-"

[kinds.script]
harness = "codex"
model = "script-model"
effort = "low"
${extra}
[roles]
lead = "reasoning"
developer = "build"
qa = "script"
site = "build"
`;

const workspaceList = '{"result":{"workspaces":[{"workspace_id":"w1","label":"study-team"}]}}';

/** Records every call and answers from files, so a test can stage any Herdr state. */
const fakeHerdr = (root: string) => `#!/bin/sh
echo "$*" >> "${root}/calls"
if [ "$1" = --session ]; then shift 2; fi
case "$1 $2" in
  "status server") [ -f "${root}/running" ] && echo "status: running" || exit 1 ;;
  "server ") touch "${root}/running" ;;
  "status --json") cat "${root}/status.json" ;;
  "workspace list") cat "${root}/workspaces.json" ;;
  "agent list") cat "${root}/agents.json" ;;
  "workspace create")
    echo '${workspaceList}' > "${root}/workspaces.json"
    echo '{"result":{"workspace":{"workspace_id":"w1"},"root_pane":{"pane_id":"p1"},"tab":{"tab_id":"t1"}}}' ;;
  "tab create") echo "{\\"result\\":{\\"root_pane\\":{\\"pane_id\\":\\"pane-$8\\"}}}" ;;
  "tab rename") if grep -qx rename "${root}/fail" 2>/dev/null; then exit 8; fi ;;
  "pane close")
    if grep -qx close "${root}/fail" 2>/dev/null; then exit 9; fi
    if [ "$3" = p1 ]; then echo '{"result":{"workspaces":[]}}' > "${root}/workspaces.json"; fi ;;
  "agent start") if grep -qx "$3" "${root}/fail" 2>/dev/null; then echo "no $3" >&2; exit 7; fi ;;
esac
`;

async function checkout({ temporaryDirectory }: Fixtures, config = fleetToml()) {
  const { path: root } = await temporaryDirectory({ prefix: 'study-agents-' });
  const repo = `${root}/repo`;
  const team = `${repo}/.agents/team`;
  const output: string[] = [];
  const attached: string[][] = [];
  const tools = {
    herdr: fakeHerdr(root),
    claude: `#!/bin/sh\n[ "$1 $2" = "auth status" ] && echo '{"loggedIn":true,"authMethod":"claude.ai"}'\nexit 0\n`,
    codex: '#!/bin/sh\nexit 0\n',
    bun: '#!/bin/sh\nexit 0\n',
    cargo: '#!/bin/sh\nexit 0\n',
    'rust-analyzer': '#!/bin/sh\nexit 0\n'
  };

  await $`mkdir -p ${team}/roles ${root}/bin`.quiet();
  await Bun.write(`${team}/fleet.toml`, config);
  await Bun.write(`${team}/team.md`, 'Team brief.\n');
  await Bun.write(`${root}/workspaces.json`, '{"result":{"workspaces":[]}}');
  await Bun.write(`${root}/agents.json`, '{"result":{"agents":[]}}');

  for (const role of ['lead', 'developer', 'qa', 'site'])
    await Bun.write(`${team}/roles/${role}.md`, `Role ${role}.\n`);

  for (const [name, body] of Object.entries(tools)) {
    await Bun.write(`${root}/bin/${name}`, body);
    await $`chmod +x ${root}/bin/${name}`.quiet();
  }

  const host: Host = {
    repo,
    env: { PATH: `${root}/bin:${optionalEnvironment('PATH')}` },
    inContainer: async () => true,
    print: (line) => output.push(line),
    warn: (line) => output.push(`! ${line}`),
    attach: async (command) => {
      attached.push(command);

      return 0;
    }
  };

  return {
    root,
    repo,
    host,
    output,
    attached,
    state: `${repo}/target/agents/study`,
    run: (...argv: string[]) => main(argv, host),
    stage: (name: string, content: string) => Bun.write(`${root}/${name}`, content),
    async calls() {
      const file = Bun.file(`${root}/calls`);

      return (await file.exists()) ? (await file.text()).trim().split('\n') : [];
    }
  };
}

const mode = async (path: string) => (await $`stat -c %a ${path}`.text()).trim();

test.runIf(process.platform === 'linux')(
  'list and dry run print the roster without touching Herdr',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    expect(await box.run('list')).toBe(0);
    expect(await box.run('up', '--dry-run', 'qa', '--session=other')).toBe(0);
    expect(box.output).toEqual([
      'Session: study | workspace: study-team | maximum agents: 3',
      'lead              claude   -                        -',
      'developer         claude   build-model              medium',
      'qa                codex    script-model             low',
      'site              claude   build-model              medium',
      'Session: other | workspace: study-team | maximum agents: 3',
      'qa                codex    script-model             low'
    ]);
    expect(await box.calls()).toEqual([]);
  }
);

test.runIf(process.platform === 'linux')(
  'invalid selectors and configuration are rejected before any Herdr call',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });
    const cases: [string[], string][] = [
      [['up', 'nobody'], '! unknown agent: nobody (see list for configured roles)'],
      [['reset', 'qa'], '! reset always replaces the whole team; omit role selectors'],
      [['up', '--fresh', 'qa'], '! --fresh restarts the whole team; omit agent selectors'],
      [['list', '--session', '-bad'], '! invalid session name'],
      [['up', '--dry-run', 'team', 'qa', 'site'], '! request exceeds max_agents=3'],
      [['down', '--fresh'], '! unrecognized argument: --fresh'],
      [['launch'], '! command must be one of: up, reset, down, doctor, list']
    ];

    for (const [argv, message] of cases) {
      expect(await box.run(...argv)).toBe(2);
      expect(box.output.at(-1)).toBe(message);
    }

    const broken = await checkout(
      { temporaryDirectory },
      fleetToml('\n[kinds.broken]\nharness = "claude"\nmodel = "m"\neffort = "minimal"\n').replace(
        'site = "build"',
        'site = "broken"'
      )
    );

    expect(await broken.run('list')).toBe(2);
    expect(broken.output).toEqual(['! invalid effort for work kind broken: minimal']);
    expect([...(await box.calls()), ...(await broken.calls())]).toEqual([]);
  }
);

test.runIf(process.platform === 'linux')(
  'up starts the server, creates the workspace and starts each missing role',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    expect(await box.run('up', 'team', 'qa')).toBe(0);

    const calls = await box.calls();
    const prompt = `${box.state}/developer.md`;

    expect(calls).toContain('--session study server');
    expect(calls).toContain(
      `--session study workspace create --cwd ${box.repo} --label study-team --no-focus`
    );
    expect(calls).toContain('--session study tab rename t1 lead');
    expect(calls).toContain(
      '--session study agent start lead --kind claude --pane p1 --timeout 60000 -- ' +
        `--append-system-prompt-file ${box.state}/lead.md --dangerously-skip-permissions ` +
        '--settings {"skipDangerousModePermissionPrompt":true} --disallowedTools Agent,Workflow'
    );
    expect(calls).toContain(
      '--session study agent start developer --kind claude --pane pane-developer --timeout 60000 -- ' +
        `--append-system-prompt-file ${prompt} --dangerously-skip-permissions ` +
        '--settings {"skipDangerousModePermissionPrompt":true} --disallowedTools Agent,Workflow ' +
        '--model build-model --effort medium'
    );
    expect(calls).toContain(
      '--session study agent start qa --kind codex --pane pane-qa --timeout 60000 -- ' +
        '--dangerously-bypass-approvals-and-sandbox --model script-model ' +
        '-c model_reasoning_effort="low"'
    );
    expect(
      calls.some((call) => call.startsWith('--session study agent prompt qa Team brief.'))
    ).toBe(true);
    expect(calls.slice(-2)).toEqual([
      '--session study workspace focus w1',
      '--session study agent focus lead'
    ]);
    expect(await Bun.file(prompt).text()).toBe(
      'Team brief.\nRole developer.\n\nHerdr session: study. ' +
        'Use herdr --session study for every message.\n' +
        `Handoff: ${box.state}/task.md (lead owns it; keep it brief).\n` +
        `Reports: ${box.state}/reports (one <role>-<topic>.md per report).\n`
    );
    expect([await mode(prompt), await mode(box.state)]).toEqual(['600', '700']);
    expect(box.attached).toEqual([['herdr', '--session', 'study']]);
    expect(box.output.at(-1)).toBe(
      'New conversations: the lead can recover the task from its handoff.'
    );
  }
);

test.runIf(process.platform === 'linux')(
  'up keeps present roles, and reset replaces the workspace and its handoff',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    await box.stage('running', '');
    await box.stage('workspaces.json', workspaceList);
    await box.stage(
      'agents.json',
      '{"result":{"agents":[{"name":"lead","workspace_id":"w1","pane_id":"p1"}]}}'
    );
    await Bun.write(`${box.state}/task.md`, 'handoff');

    expect(await box.run('up', '--no-attach')).toBe(0);
    expect(box.output).toContain('lead already present; keeping its conversation.');
    expect(box.attached).toEqual([]);

    const kept = await box.calls();

    expect(kept).not.toContain('--session study server');
    expect(kept.filter((call) => call.includes(' agent start '))).toHaveLength(1);
    expect(await Bun.file(`${box.state}/task.md`).exists()).toBe(true);

    expect(await box.run('up', '--no-attach', 'developer', 'qa', 'site')).toBe(2);
    expect(box.output.at(-1)).toBe('! team would exceed MAX_AGENTS=3');

    expect(await box.run('reset', '--no-attach')).toBe(0);
    expect(await box.calls()).toContain('--session study workspace close w1');
    expect(await Bun.file(`${box.state}/task.md`).exists()).toBe(false);
    expect(box.output.at(-1)).toBe('New conversations started with no prior handoff.');
  }
);

test.runIf(process.platform === 'linux')(
  'a role that fails to start loses its new pane and reports the provider status',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    await box.stage('fail', 'developer\n');

    expect(await box.run('up', '--no-attach')).toBe(7);
    expect(await box.calls()).toContain('--session study pane close pane-developer');
    expect(box.output.slice(-2)).toEqual([
      '! failed to start developer; removed its new pane',
      '! command failed: herdr'
    ]);

    const again = await Fleet.load(parseArguments(['down']), box.host);

    await again.lock();
    again.unlock();
  }
);

test.runIf(process.platform === 'linux')(
  'down closes the workspace or only the selected panes',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    expect(await box.run('down')).toBe(0);
    await box.stage('running', '');
    expect(await box.run('down')).toBe(0);
    expect(box.output).toEqual(['No team is running.', 'No team workspace is open.']);

    await box.stage('workspaces.json', workspaceList);
    await box.stage(
      'agents.json',
      '{"result":{"agents":[{"name":"qa","workspace_id":"w1","pane_id":"p7"},' +
        '{"name":"qa","workspace_id":"w2","pane_id":"p8"},' +
        '{"name":"lead","workspace_id":"w1","pane_id":"p1"}]}}'
    );

    expect(await box.run('down', 'qa')).toBe(0);
    expect((await box.calls()).filter((call) => call.includes(' close '))).toEqual([
      '--session study pane close p7'
    ]);

    expect(await box.run('down')).toBe(0);
    expect((await box.calls()).at(-1)).toBe('--session study workspace close w1');
    expect(box.output.at(-1)).toBe('Closed study-team in study.');
  }
);

test.runIf(process.platform === 'linux')(
  'a second launcher is refused while the session is locked',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });
    const holder = await Fleet.load(parseArguments(['down']), box.host);

    await holder.lock();
    await box.stage('running', '');

    expect(await box.run('down')).toBe(2);
    expect(box.output).toEqual(['! another launcher is changing session study']);

    holder.unlock();
    expect(await box.run('down')).toBe(0);
  }
);

test.runIf(process.platform === 'linux')(
  'plugin actions act only on the session and workspace that invoked them',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });
    const plugin = {
      HERDR_PLUGIN_ID: 'study.team',
      HERDR_PLUGIN_ACTION_ID: 'study.team.stop',
      HERDR_SOCKET_PATH: '/run/herdr.sock',
      HERDR_WORKSPACE_ID: 'w1'
    };

    await box.stage('running', '');
    await box.stage('workspaces.json', workspaceList);
    await box.stage('status.json', '{"server":{"socket":"/run/herdr.sock","session":"menu"}}');

    expect(await box.run('down', '--plugin')).toBe(2);
    expect(box.output.at(-1)).toBe('! plugin action is not study.team');

    Object.assign(box.host.env, plugin);
    expect(await box.run('up', '--plugin', '--no-attach')).toBe(2);
    expect(box.output.at(-1)).toBe('! plugin action stop cannot run up');

    expect(await box.run('down', '--plugin')).toBe(0);
    expect(box.output.at(-1)).toBe('Closed study-team in menu.');
    expect((await box.calls()).at(-1)).toBe('workspace close w1');

    box.host.env.HERDR_WORKSPACE_ID = 'w9';
    expect(await box.run('down', '--plugin')).toBe(2);
    expect(box.output.at(-1)).toBe('! plugin action did not originate in the Study team workspace');

    await box.stage('status.json', '{"server":{"socket":"/run/other.sock","session":"menu"}}');
    expect(await box.run('down', '--plugin')).toBe(2);
    expect(box.output.at(-1)).toBe('! plugin socket does not match the active Herdr session');
  }
);

test.runIf(process.platform === 'linux')(
  'a failed first tab rename releases the new pane and the session lock for retry',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    await box.stage('fail', 'rename\n');
    expect(await box.run('up', '--no-attach')).toBe(8);
    expect((await box.calls()).at(-1)).toBe('--session study pane close p1');

    await box.stage('fail', '');
    expect(await box.run('up', '--no-attach')).toBe(0);
    expect((await box.calls()).filter((call) => call.includes('workspace create'))).toHaveLength(2);
  }
);

test.runIf(process.platform === 'linux')(
  'a failed cleanup preserves the provider exit status and the existing workspace',
  async ({ temporaryDirectory, expect }) => {
    const box = await checkout({ temporaryDirectory });

    await box.stage('workspaces.json', workspaceList);
    await box.stage('fail', 'developer\nclose\n');
    expect(await box.run('up', 'developer', '--no-attach')).toBe(7);
    expect(box.output.at(-2)).toContain('could not close pane pane-developer');
    expect((await box.calls()).filter((call) => call.includes(' close '))).toEqual([
      '--session study pane close pane-developer'
    ]);
  }
);
