import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test.for([
  [
    'requires page presentation and behavioral tests beside each page',
    {
      'packages/client/src/pages/home/page.tsx': `export function Page() { return null; }`,
      'packages/client/src/pages/home/page.logic.ts': `export const load = () => 1;`,
      'packages/client/src/pages/home/use-page.ts': `export const usePage = () => 1;`
    },
    3
  ],
  [
    'keeps route modules declarative and page composition free of state',
    {
      'packages/client/src/routes/Home.tsx': `import { useState } from 'react'; export const extra = 1; export const Route = {}; const Page = () => <div />;`,
      'packages/client/src/pages/home/page.tsx': `import { useState } from 'react'; export function Page() { const [x] = useState(1); return null; }`,
      'packages/client/src/pages/home/page.view.tsx': `export const PageView = () => null;`,
      'packages/client/src/pages/home/page.test.tsx': `export {};`,
      'packages/client/src/pages/home/page.view.test.tsx': `export {};`
    },
    4
  ],
  [
    'route components cannot hide lifecycle ownership behind imported hooks or inline functions',
    {
      'packages/client/src/routes/Home.tsx': `
      import { createFileRoute } from '@tanstack/react-router';
      import { useSidebar } from '../app/shell/use-sidebar';
      export const Route = createFileRoute('/Home')({
        component: function Page() { useSidebar({}); return null; }
      });
    `
    },
    2
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'web-page-contract', files, true);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test('accepts tested static pages without inventing asynchronous logic', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-page-contract',
      {
        'packages/client/src/pages/home/page.tsx': `import { PageView } from './page.view'; export function Page() { return <PageView />; }`,
        'packages/client/src/pages/home/page.view.tsx': `export function PageView() { return null; }`,
        'packages/client/src/pages/home/page.test.tsx': `export {};`,
        'packages/client/src/pages/home/page.view.test.tsx': `export {};`
      },
      true
    )
  ).toStrictEqual([]);
});

test('route boundaries reference imported components and may validate or redirect inline', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-page-contract',
      {
        'packages/client/src/routes/Home.tsx': `
      import { createFileRoute, redirect } from '@tanstack/react-router';
      import { Page } from '../pages/home/page';
      export const Route = createFileRoute('/Home')({
        component: Page, beforeLoad: () => { throw redirect({ to: '/Settings' }); }
      });
    `
      },
      true
    )
  ).toStrictEqual([]);
});
