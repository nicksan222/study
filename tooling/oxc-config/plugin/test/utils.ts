import { temporaryDirectory } from '@study/server/testing/support';
import type { UnitAssert, UnitTestContext } from '@study/tooling/testing/unit';

const join = (...parts: string[]) => parts.join('/').replaceAll(/\/{2,}/g, '/');

const dirname = (path: string) => path.slice(0, path.lastIndexOf('/'));

export const root = Bun.fileURLToPath(new URL('../../../../', import.meta.url));

const vp = join(root, 'node_modules/.bin/vp');

const oxlint = join(
  dirname(Bun.resolveSync('oxlint/package.json', dirname(Bun.resolveSync('vite-plus', root)))),
  'bin/oxlint'
);

export const pluginPath = 'tooling/oxc-config/plugin';

type Diagnostic = {
  code: string;
  filename: string;
  message: string;
};

async function writeSources(files: Record<string, string>, directory: string): Promise<void> {
  for (const [name, source] of Object.entries(files)) {
    // Bun creates missing parent directories.
    await Bun.write(join(directory, name), source);
  }
}

async function runLint(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  directory: string,
  paths: readonly string[],
  rule?: string
): Promise<Diagnostic[]> {
  const assert: UnitAssert = assertions;

  const config = join(directory, 'oxlintrc.json');

  if (rule)
    await Bun.write(
      config,
      JSON.stringify({
        jsPlugins: [{ name: 'study', specifier: join(root, pluginPath, 'index.ts') }],
        categories: { correctness: 'off' },
        rules: { [`study/${rule}`]: 'error' }
      })
    );

  const result = Bun.spawnSync(
    [
      process.execPath,
      rule ? oxlint : vp,
      ...(rule ? [] : ['lint']),
      '--config',
      rule ? config : join(root, 'vite.config.ts'),
      '--no-ignore',
      '--format',
      'json',
      ...paths
    ],
    { cwd: root }
  );
  const stderr = result.stderr.toString();
  const stdout = result.stdout.toString();

  assertLintStatus({ assert }, result.exitCode, stderr, stdout);
  const output = JSON.parse(stdout) as { diagnostics: Diagnostic[] };

  assert.strictEqual(result.exitCode, output.diagnostics.length ? 1 : 0, stderr);

  return output.diagnostics;
}

export async function lintFiles(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  files: Record<string, string>,
  rule?: string,
  workspace = false
): Promise<Diagnostic[]> {
  const assert: UnitAssert = assertions;

  await using temporary = await temporaryDirectory({ prefix: 'oxlint-quality-' });
  const directory = temporary.path;
  const server = join(directory, 'packages/server');

  await writeSources(files, workspace ? directory : server);

  return await runLint(
    { assert },
    directory,
    Object.keys(files).map((name) => join(workspace ? directory : server, name)),
    rule
  );
}

export function lintRule(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  rule: string,
  files: Record<string, string>,
  workspace = false
): Promise<Diagnostic[]> {
  const assert: UnitAssert = assertions;

  return lintFiles({ assert }, files, rule, workspace);
}

/** Run workspace fixtures through the shared runner and retain their supplied paths. */
export async function lintRulePaths(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  rule: string,
  files: Record<string, string>
): Promise<string[]> {
  const assert: UnitAssert = assertions;

  const paths = Object.keys(files).sort((a, b) => b.length - a.length);

  return (await lintRule({ assert }, rule, files, true))
    .map(({ filename }) => {
      const path = paths.find((candidate) => filename.endsWith(`/${candidate}`));

      assert.ok(path, filename);

      return path;
    })
    .sort();
}

export function checkWiring(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  rules: string[],
  configured: Record<string, unknown>,
  testFiles: string[],
  overrides: Record<string, unknown>[] = []
): void {
  const assert: UnitAssert = assertions;
  const configurations = [configured, ...overrides];

  for (const rule of rules) {
    assert.ok(
      configurations.some((entries) => Object.hasOwn(entries, `study/${rule}`)),
      `study/${rule} must be enabled as an error`
    );
    assert.ok(testFiles.includes(`${rule}.test.ts`), `missing test for study/${rule}`);
  }

  for (const entries of configurations) {
    for (const [name, severity] of Object.entries(entries)) {
      if (!name.startsWith('study/')) continue;

      assert.ok(rules.includes(name.slice('study/'.length)), `unknown rule ${name}`);
      assert.strictEqual(
        Array.isArray(severity) ? severity[0] : severity,
        'error',
        `${name} must remain an error`
      );
    }
  }
}

export function assertDiagnostics(
  { expect, assert: assertions }: Pick<UnitTestContext, 'expect' | 'assert'>,
  rule: string,
  diagnostics: Diagnostic[],
  expected: [string, string][]
): void {
  const assert: UnitAssert = assertions;

  expect(
    diagnostics
      .map(({ code, filename, message }) => {
        assert.strictEqual(code, `study(${rule})`);
        const marker = '/packages/server/';

        assert.ok(filename.includes(marker), filename);

        return [filename.split(marker)[1], message];
      })
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  ).toStrictEqual(expected.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

function assertLintStatus(
  { assert: assertions }: Pick<UnitTestContext, 'assert'>,
  status: number | null,
  stderr: string,
  stdout: string
): void {
  const assert: UnitAssert = assertions;

  assert.ok(status === 0 || status === 1, stderr || stdout);
}
