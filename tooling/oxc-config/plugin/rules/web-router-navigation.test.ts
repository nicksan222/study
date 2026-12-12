import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test.for([
  [
    'rejects manual browser navigation and raw search decoding',
    {
      'packages/client/src/pages/home/use-page.ts': `
        window.history.pushState({}, '', '/home');
        history.replaceState({}, '', '/');
        window.location.hash = '/home';
        location.assign('/home');
        const search = new URLSearchParams(location.search);
        const path = location.pathname;
      `,
      'packages/client/src/pages/home/page.view.tsx': `export const view = <><a href="/home">Home</a><a href="#/settings">Settings</a><a href="https://example.com">External</a></>;`
    },
    8
  ],
  [
    'host environment reads do not permit navigation or leak into feature modules',
    {
      'packages/client/src/lib/host.ts': `window.location.assign('/home'); const path = window.location.pathname;`,
      'packages/client/src/lib/transport/client.ts': `const origin = window.location.origin;`,
      'packages/client/src/pages/home/use-page.ts': `const protocol = window.location.protocol;`
    },
    4
  ],
  [
    'destructured browser aliases cannot bypass TanStack navigation',
    {
      'packages/client/src/pages/home/use-page.ts': `
      const { history: navigation, location: url } = window;
      navigation.pushState({}, '', '/home');
      url.assign('/settings');
      const Search = URLSearchParams;
      export const state = new Search('?id=1');
    `
    },
    3
  ],
  [
    'rejects hash history and nonstandard internal paths including route declarations',
    {
      'packages/client/src/app/router.ts': `import { createHashHistory as history } from '@tanstack/react-router';`,
      'packages/client/src/routes/MediaList.tsx': `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/MediaList')({ component: Page });`,
      'packages/client/src/app/shell/links.ts': `export const links = ['/Home', '/media_list', '/#/notes', '/notes/'];`
    },
    6
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'web-router-navigation', files, true);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test('allows the router adapter, transport discovery and external links', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-router-navigation',
      {
        'packages/client/src/app/router.ts': `const parse = (search) => new URLSearchParams(search);`,
        'packages/client/src/lib/host.ts': `const origin = window.location.origin; const protocol = window.location.protocol;`,
        'packages/client/src/pages/home/page.view.tsx': `import { Link } from '@tanstack/react-router'; export const view = <><Link to="/home" /><a href="https://example.com">External</a></>;`
      },
      true
    )
  ).toStrictEqual([]);
});

test('permits browser history, kebab-case paths and parameterized route segments', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-router-navigation',
      {
        'packages/client/src/app/router.ts': `import { createBrowserHistory } from '@tanstack/react-router'; const parse = (search) => new URLSearchParams(search);`,
        'packages/client/src/app/shell/links.ts': `export const links = ['/', '/home', '/media-list', '/projects/$projectId/notes/$noteId', 'https://example.com/SomePage'];`
      },
      true
    )
  ).toStrictEqual([]);
});

test('Home project links and collection destinations use router search rather than manual browser navigation', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'web-router-navigation',
    {
      'packages/client/src/pages/home/unsafe.tsx': `export const view = <a href="/projects?project=9007199254740993">Collections</a>;`,
      'packages/client/src/features/collections/unsafe.tsx': `window.location.assign('/library?project=9007199254740993');`,
      'packages/client/src/pages/home/page.view.tsx': `
        import { Link } from '@tanstack/react-router';
        export const view = (
          <>
            <Link to="/notes" search={{ project: search.project }} />
            <Link to="/library" search={{ project: search.project }} />
            <Link to="/projects" search={{ project: search.project }} />
          </>
        );
      `
    },
    true
  );

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/unsafe.tsx')));
});

test('proposal result and captured input links use typed route search for exact versions', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-router-navigation',
      {
        'packages/client/src/features/document-editing/proposal-review.tsx': `
      import {Link} from '@tanstack/react-router';
      export const result = <Link to="/materials/$materialId" params={{materialId: String(materialId)}} search={{version: String(resultVersionId)}} />;
    `,
        'packages/client/src/features/note-workspace/history.tsx': `
      import {Link} from '@tanstack/react-router';
      export const input = <Link to="/materials/$materialId" params={{materialId: String(input.materialId)}} search={{version: String(input.versionId)}} />;
    `
      },
      true
    )
  ).toStrictEqual([]);
  const diagnostics = await lintRule(
    { assert },
    'web-router-navigation',
    {
      'packages/client/src/features/document-editing/proposal-review.tsx': `
      export const open = () => window.location.assign('/materials/41?version=103');
      export const result = <a href="/materials/41?version=103">Open</a>;
    `
    },
    true
  );

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
});

test('permits bound TanStack index route IDs while retaining strict actual navigation paths', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'web-router-navigation',
    {
      'packages/client/src/routes/notes.index.tsx': `import { createFileRoute as fileRoute } from '@tanstack/react-router';
        export const Route = fileRoute('/notes/')({component: Page});`,
      'packages/client/src/routes/notes.tsx': `import { createFileRoute } from '@tanstack/react-router'; createFileRoute('/notes/')({});`,
      'packages/client/src/routes/notes/index.tsx': `import { createFileRoute } from '@tanstack/react-router'; createFileRoute('/notes/')({});`,
      'packages/client/src/routes/unsafe.tsx': `import { createFileRoute as fileRoute } from '@tanstack/react-router';
        fileRoute('/Notes/')({});
        function shadow(fileRoute) { return fileRoute('/notes/')({}); }
        const badNavigation = '/notes/';`,
      'packages/client/src/routes/other.tsx': `import { createFileRoute } from 'another-router'; createFileRoute('/notes/')({});`,
      'packages/client/src/app/shell/links.tsx': `import { Link } from '@tanstack/react-router'; const view = <Link to="/notes/" />;`
    },
    true
  );

  assert.strictEqual(diagnostics.length, 6, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => !filename.endsWith('/notes.index.tsx')));
});
