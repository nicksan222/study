import { test } from '@study/tooling/testing/unit';
import type { UnitAssert, UnitTestContext } from '@study/tooling/testing/unit';
import { $ } from 'bun';

import { checkWebview } from './smoke-macos-webview';

const forever = 'setInterval(() => {}, 1 << 30);';

async function runApp(
  { temporaryDirectory }: Pick<UnitTestContext, 'temporaryDirectory'>,
  code: string,
  timeout = 5_000
): Promise<unknown> {
  const { path: directory } = await temporaryDirectory({ executable: true });

  await Bun.write(
    `${directory}/study`,
    `#!/usr/bin/env bun
${code}
`
  );
  await $`chmod +x ${directory}/study`;

  return await checkWebview(`${directory}/study`, timeout).catch((error: unknown) => error);
}

test.for(['stdout', 'stderr'] as const)(
  'a WebView health snapshot on %s passes with a fresh database',
  async (stream, { assert: assertions, temporaryDirectory }) => {
    const assert: UnitAssert = assertions;

    const result = await runApp(
      { temporaryDirectory },
      `
if (await Bun.file(Bun.env.STUDY_DATABASE).exists()) throw new Error('Database is not fresh');
process.${stream}.write('INFO study_desktop: WebView received a healthy server snapshot\\n');
${forever}`
    );

    assert.isUndefined(result);
  }
);

test('native startup without WebView health fails', async ({
  assert: assertions,
  temporaryDirectory
}) => {
  const assert: UnitAssert = assertions;

  const error = await runApp({ temporaryDirectory }, "console.log('writing the diagnostic log');");

  assert.instanceOf(error, Error);
  assert.include((error as Error).message, 'without a healthy WebView');
});

test('an unresponsive WebView fails at the deadline', async ({
  assert: assertions,
  temporaryDirectory
}) => {
  const assert: UnitAssert = assertions;

  const error = await runApp({ temporaryDirectory }, forever, 100);

  assert.instanceOf(error, Error);
  assert.include((error as Error).message, 'did not report a healthy WebView');
});
