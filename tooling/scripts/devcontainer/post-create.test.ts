import { optionalEnvironment } from '@study/env';
import { test } from '@study/tooling/testing/unit';
import type { UnitTestContext } from '@study/tooling/testing/unit';
/** Run the container setup against an isolated HOME, checkout and fake tools. */
import { $ } from 'bun';

const script = Bun.fileURLToPath(new URL('./post-create.ts', import.meta.url));

type Fixtures = Pick<UnitTestContext, 'temporaryDirectory' | 'spawnTestProcessSync'>;

/** Fake tools append their arguments to `calls`; `fail` lists invocations that exit 1. */
async function container({ temporaryDirectory, spawnTestProcessSync }: Fixtures, fail = '') {
  const { path } = await temporaryDirectory({ prefix: 'study-post-create-' });
  const root = (await $`realpath ${path}`.text()).trim();
  const home = `${root}/home`;
  const repo = `${root}/repo`;
  const copied = `${repo}/tooling/scripts/devcontainer/post-create.ts`;
  const tool = `#!/bin/sh
echo "$(basename "$0") $*" >> "${root}/calls"
case "$(basename "$0") $*" in ${fail || 'never'}) exit 1 ;; esac
`;

  await $`mkdir -p ${home}/.config/study-devcontainer ${repo}/.claude ${root}/bin`.quiet();
  await $`mkdir -p ${repo}/tooling/scripts/devcontainer`.quiet();
  await Bun.write(copied, Bun.file(script));

  for (const name of ['herdr', 'claude', 'gh', 'mise', 'bun', 'codex']) {
    await Bun.write(`${root}/bin/${name}`, tool);
    await $`chmod +x ${root}/bin/${name}`.quiet();
  }

  return {
    home,
    repo,
    calls: async () => (await Bun.file(`${root}/calls`).text()).trim().split('\n'),
    setup(env: Record<string, string> = {}) {
      const result = spawnTestProcessSync([process.execPath, copied], {
        env: {
          PATH: `${root}/bin:${optionalEnvironment('PATH')}`,
          HOME: home,
          GIT_CONFIG_NOSYSTEM: '1',
          ...env
        },
        stdout: 'pipe',
        stderr: 'pipe'
      });

      return {
        exit: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString()
      };
    }
  };
}

test.runIf(process.platform !== 'win32')(
  'setup connects the mounted logins and is safe to repeat',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const box = await container({ temporaryDirectory, spawnTestProcessSync });
    const hook = (command: string) => ({ matcher: '', hooks: [{ type: 'command', command }] });
    const custom = `bash "${box.home}/.claude/hooks/herdr-agent-state.sh" session && true`;

    await Bun.write(
      `${box.home}/.claude/settings.json`,
      JSON.stringify({
        theme: 'dark',
        hooks: {
          Unrecognized: { custom: true },
          PreToolUse: [null, { hooks: 'custom' }, { hooks: [null] }],
          SessionStart: [
            hook(`bash "${box.home}/.claude/hooks/herdr-agent-state.sh" session`),
            hook(`bash '${box.home}/.claude/hooks/herdr-agent-state.sh' session`),
            hook(custom)
          ]
        }
      })
    );
    await Bun.write(
      `${box.home}/.claude.json`,
      JSON.stringify({ projects: { '/other': { a: 1 } } })
    );
    await Bun.write(
      `${box.repo}/.claude/settings.json`,
      JSON.stringify({
        extraKnownMarketplaces: { team: { source: { source: 'github', repo: 'acme/plugins' } } },
        enabledPlugins: { 'kept@team': true, 'off@team': false }
      })
    );
    await Bun.write(
      `${box.home}/.config/study-devcontainer/git-identity`,
      '[user]\n\tname = Ada\n\temail = ada@example.test\n'
    );
    await Bun.write(`${box.home}/.config/study-devcontainer/gh-token`, 'token\n');
    await Bun.write(`${box.home}/.bashrc`, 'alias ll="ls -l"\n');

    expect(box.setup()).toMatchObject({ exit: 0, stdout: expect.not.stringContaining('GitHub') });
    expect(box.setup().exit).toBe(0);

    const settings = await Bun.file(`${box.home}/.claude/settings.json`).json();
    const portable = 'bash "$HOME/.claude/hooks/herdr-agent-state.sh" session';

    expect(settings.theme).toBe('dark');
    expect(settings.hooks.Unrecognized).toEqual({ custom: true });
    expect(settings.hooks.PreToolUse).toEqual([null, { hooks: 'custom' }, { hooks: [null] }]);
    expect(settings.hooks.SessionStart).toEqual([hook(portable), hook(custom)]);
    expect(await Bun.file(`${box.home}/.claude.json`).json()).toEqual({
      projects: { '/other': { a: 1 }, [box.repo]: { hasTrustDialogAccepted: true } }
    });

    const source = `. ${box.repo}/tooling/scripts/devcontainer/shell-env.sh`;

    expect(await Bun.file(`${box.home}/.bashrc`).text()).toBe(`alias ll="ls -l"\n${source}\n`);
    expect(await Bun.file(`${box.home}/.profile`).text()).toBe(`${source}\n`);
    expect(await Bun.file(`${box.home}/.gitconfig`).text()).toBe(
      `[include]\n\tpath = ${box.home}/.config/study-devcontainer/git-identity\n`
    );
    expect((await box.calls()).slice(0, 9)).toEqual([
      'herdr integration install claude',
      'claude plugin marketplace add acme/plugins --scope project',
      'claude plugin install kept@team --scope project',
      'gh auth setup-git',
      'mise run setup:workspace',
      'bun --version',
      'claude --version',
      'herdr --version',
      'codex --version'
    ]);
  }
);

test.runIf(process.platform !== 'win32')(
  'a first start without logins finishes with hints',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const box = await container(
      { temporaryDirectory, spawnTestProcessSync },
      '"claude plugin install broken@team --scope project"'
    );

    await Bun.write(
      `${box.repo}/.claude/settings.json`,
      JSON.stringify({ enabledPlugins: { 'broken@team': true } })
    );

    const result = box.setup({ GH_TOKEN: '', CLAUDE_CODE_OAUTH_TOKEN: '' });

    expect(result.exit).toBe(0);
    expect(result.stdout.split('\n').filter((line) => line.startsWith('hint: '))).toEqual([
      'hint: no Claude login: run claude once and sign in; it is saved on the host',
      'hint: cannot install the plugin broken@team',
      'hint: rebuild the devcontainer to forward the host Git author identity',
      'hint: no GitHub login: run gh auth login on the host, then rebuild the container'
    ]);
    expect(await box.calls()).not.toContain('gh auth setup-git');
  }
);

test.runIf(process.platform !== 'win32')(
  'a failing required step stops the setup',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const box = await container(
      { temporaryDirectory, spawnTestProcessSync },
      '"mise run setup:workspace"'
    );
    const result = box.setup();

    expect(result.exit).toBe(1);
    expect(result.stderr).toContain(
      'Container setup failed: mise run setup:workspace exited with status 1'
    );
    expect(await box.calls()).not.toContain('bun --version');
  }
);

test.runIf(process.platform !== 'win32').for(['root', 'projects', 'workspace'])(
  'setup preserves an invalid %s value in the mounted login file',
  async (scope, { temporaryDirectory, spawnTestProcessSync, expect }) => {
    const box = await container({ temporaryDirectory, spawnTestProcessSync });
    const path = `${box.home}/.claude.json`;
    const projects = scope === 'workspace' ? { [box.repo]: null } : ['preserve'];
    const original = JSON.stringify(scope === 'root' ? null : { projects }, null, 2);

    await Bun.write(path, original);
    const result = box.setup();

    expect(result.exit).toBe(1);
    expect(result.stderr).toContain('Expected an object');
    expect(await Bun.file(path).text()).toBe(original);
  }
);
