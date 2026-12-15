import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const definition = `import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';
export const site = defineStub({ routes: { page: { method: 'GET', path: '/', response: z.string() } } });`;

test('server stub servers live alone in declarative stub files', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'server-stub-servers',
    {
      'packages/server/src/sources/web-site.stub.ts': definition,
      'packages/server/src/sources/sources.service.spec.ts': `import { site } from './web-site.stub.ts';
await using stub = site.start().once('page', { body: 'Page' });
export const url = stub.url;`,
      'packages/server/src/sources/inline.spec.ts': `await using site = Bun.serve({ port: 0, fetch: () => new Response('page') });
export const url = site.url;`,
      'packages/server/src/sources/serving.stub.ts': `export const server = Bun.serve({ port: 0, fetch: () => new Response('page') });`,
      'packages/server/src/sources/helper.spec.ts': `import { defineStub } from '@study/server/testing/support';
export const site = defineStub({ routes: {} });`,
      'packages/server/src/sources/pair.stub.ts': `import { defineStub } from '@study/server/testing/support';
export const first = defineStub({ routes: {} });
export const second = defineStub({ routes: {} });`,
      'packages/server/src/sources/extra.stub.ts': `${definition}
export const page = '<p>Page</p>';`,
      'packages/server/src/sources/local.stub.ts': `import { defineStub } from '@study/server/testing/support';
const site = defineStub({ routes: {} });
export default site;`,
      'packages/server/src/sources/sources.service.ts': `import { site } from './web-site.stub.ts';
export const routes = site.routes;`,
      'packages/server/src/auth/chatgpt-signin.ts': `export const callback = Bun.serve({ port: 0, fetch: () => new Response('ok') });`
    },
    true
  );

  expect(
    diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
  ).toEqual([
    'extra.stub.ts: A *.stub.ts file exports exactly one defineStub definition and nothing else.',
    'helper.spec.ts: Call defineStub only in a *.stub.ts file.',
    'inline.spec.ts: Declare stub servers with defineStub in their own *.stub.ts file.',
    'local.stub.ts: A *.stub.ts file exports exactly one defineStub definition and nothing else.',
    'pair.stub.ts: A *.stub.ts file exports exactly one defineStub definition and nothing else.',
    'serving.stub.ts: A *.stub.ts file exports exactly one defineStub definition and nothing else.',
    'serving.stub.ts: Declare stub servers with defineStub in their own *.stub.ts file.',
    'sources.service.ts: Only tests import *.stub.ts files.'
  ]);
});
