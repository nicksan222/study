import { test } from '@study/tooling/testing/unit';
import type { UnitAssert, UnitTestContext } from '@study/tooling/testing/unit';
import { $ } from 'bun';

import { manifestProblem, readinessUrl, smokeRuntime, speechInitialized } from './smoke-runtime';

// Stands in for the bundled Bun: answers the speech probe, the API probe and the server.
const fakeBun = `#!/usr/bin/env bun
const [entry, ...rest] = Bun.argv.slice(2);
if (entry.endsWith('worker.ts')) {
  if (rest.join(' ') !== '--probe') throw new Error('Expected exactly one --probe argument');
  console.log(Bun.env.TEST_SPEECH_RESULT);
  process.exit(Number(Bun.env.TEST_SPEECH_EXIT));
}
const database = Bun.file(Bun.env.STUDY_DATABASE);
if (entry === '-') {
  if (Bun.env.STUDY_PROBE_URL !== 'http://127.0.0.1:12345') throw new Error('Invalid probe URL');
  if (rest[0] === 'fresh' && !(await database.exists())) await Bun.write(database, 'project');
  else if (rest[0] === 'reopen' && await database.text() === 'project') await Bun.write(Bun.env.TEST_RESULT, 'reopened');
  else throw new Error('Unexpected database state');
  process.exit(0);
}
process.stdout.write(JSON.stringify({ url: 'http://127.0.0.1:12345' }) + '\\n' + Bun.env.TEST_EXTRA_STDOUT);
for await (const _ of Bun.stdin.stream());
`;

async function smoke(
  { temporaryDirectory }: Pick<UnitTestContext, 'temporaryDirectory'>,
  speech: unknown,
  speechExit: number,
  extraStdout = ''
): Promise<unknown> {
  const { path: runtime } = await temporaryDirectory({ executable: true });

  for (const notice of ['NOTICE', 'LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-T3CODE'])
    await Bun.write(`${runtime}/licenses/${notice}`, 'license');

  await $`mkdir -p ${runtime}/server/node_modules ${runtime}/server/packages/server`;
  await Bun.write(`${runtime}/libsqlite3.dylib`, 'fixture');
  await Bun.write(`${runtime}/bun`, fakeBun);
  await $`chmod +x ${runtime}/bun`;

  const environment = {
    ...Bun.env,
    TEST_SPEECH_RESULT: JSON.stringify(speech),
    TEST_SPEECH_EXIT: String(speechExit),
    TEST_EXTRA_STDOUT: extraStdout,
    TEST_RESULT: `${runtime}/result`
  };

  try {
    await smokeRuntime(runtime, environment);

    return await Bun.file(environment.TEST_RESULT).text();
  } catch (error) {
    return error;
  }
}

test('a model-free runtime reopens the project written by the fresh probe', async ({
  assert: assertions,
  temporaryDirectory
}) => {
  const assert: UnitAssert = assertions;

  assert.equal(await smoke({ temporaryDirectory }, { initialized: true }, 0), 'reopened');
});

test.for([
  ['a backend failure cannot pass as a missing model', { kind: 'model_unavailable' }, 1],
  ['a valid marker cannot hide a process failure', { initialized: true }, 1],
  ['a truthy marker is not a boolean', { initialized: 1 }, 0]
] as const)('%s', async ([, speech, exit], { assert: assertions, temporaryDirectory }) => {
  const assert: UnitAssert = assertions;

  const error = await smoke({ temporaryDirectory }, speech, exit);

  assert.instanceOf(error, Error);
  assert.include((error as Error).message, 'Bundled speech runtime initialization failed');
});

test('server stdout contains only the readiness line', async ({
  assert: assertions,
  temporaryDirectory
}) => {
  const assert: UnitAssert = assertions;

  const error = await smoke({ temporaryDirectory }, { initialized: true }, 0, 'extra output\n');

  assert.instanceOf(error, Error);
  assert.include((error as Error).message, 'extra output');
});

test.for([
  [0, '{"initialized":true}', true],
  [1, '{"initialized":true}', false],
  [0, '{"initialized":1}', false],
  [0, '{"initialized":true,"extra":"value"}', false],
  [0, '[true]', false],
  [0, 'not json', false]
] as const)(
  'speech exit %i with %s counts as initialized: %s',
  ([exit, stdout, expected], { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    assert.equal(speechInitialized(exit, stdout), expected);
  }
);

test('readiness must be a bare loopback HTTP origin', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.equal(readinessUrl('{"url":"http://127.0.0.1:4000"}'), 'http://127.0.0.1:4000');

  for (const line of [
    '{"url":"https://127.0.0.1:4000"}',
    '{"url":"http://localhost:4000"}',
    '{"url":"http://127.0.0.1"}',
    '{"url":"http://127.0.0.1:4000/api"}',
    '{"url":"http://user@127.0.0.1:4000"}',
    '{"url":"http://127.0.0.1:4000?q"}',
    '{"url":"http://127.0.0.1:4000","extra":1}'
  ])
    assert.throws(() => readinessUrl(line), 'Invalid server readiness');
});

test.for([
  [{ name: 'mermaid' }, 'linux', 'model or diagram'],
  [{ name: '@mermaid-js/parser' }, 'darwin', 'model or diagram'],
  [{ name: 'onnxruntime-node' }, 'win32', 'model or diagram'],
  [{ name: 'sqlite-vec' }, 'linux', 'model or diagram'],
  [{ name: 'some-native', libc: ['musl'] }, 'linux', 'musl-only'],
  [{ name: 'some-native', libc: ['musl'] }, 'darwin', undefined],
  [{ name: 'some-native', libc: ['glibc'] }, 'linux', undefined],
  [{ name: 'zod' }, 'linux', undefined]
] as const)(
  'manifest %o on %s is rejected for %s',
  ([manifest, platform, problem], { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    const result = manifestProblem(manifest, platform);

    if (problem) assert.include(result, problem);
    else assert.isUndefined(result);
  }
);
