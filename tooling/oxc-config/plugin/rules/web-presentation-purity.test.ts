import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable.for([
  [
    'views cannot fetch, run page hooks or own application state',
    {
      'apps/client/src/pages/home/page.view.tsx': `
        import { useNavigate } from '@tanstack/react-router';
        import { useQuery } from '@tanstack/react-query';
        import { useState as state } from 'react';

        import { load } from './page.logic';
        import { usePage } from './use-page';
      `,
      'apps/client/src/pages/home/page.logic.ts': `import { useState } from 'react'; import { Button } from '@study/ui'; import { Link } from '@tanstack/react-router';`,
      'apps/client/src/pages/home/other.logic.tsx': `export const element = <div />;`
    },
    9
  ],
  [
    'presentation cannot access browser globals or hide DOM mutations behind aliases',
    {
      'apps/client/src/pages/home/page.view.tsx': `
      const storage = window.localStorage;
      export function PageView() {
        storage.setItem('key', 'value');
        document.body.classList.add('changed');
        localStorage.clear();
        globalThis.document.body.textContent = 'changed';
        return null;
      }
    `
    },
    4
  ],
  [
    'extension-correct localization aliases remain presentation-safe',
    {
      'apps/client/src/pages/home/page.view.tsx': "import {useI18n} from '#client/lib/i18n.tsx';",
      'apps/client/src/pages/settings/page.view.tsx':
        "import {useSettings} from '#client/lib/use-settings.ts';"
    },
    1
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'web-presentation-purity', files, true);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test.unit.stable(
  'views accept presentation hooks, declarative links and type-only contracts',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lintRule(
        { assert },
        'web-presentation-purity',
        {
          'apps/client/src/pages/home/page.view.tsx': `
        import { useNowMinute } from '@study/ui';
        import { Link } from '@tanstack/react-router';

        import { useI18n } from '../../lib/i18n';
        import type { Model } from './use-page';
        export const PageView = () => <Link to="/Home" />;
      `,
          'apps/client/src/pages/home/page.logic.ts': `import { queryOptions } from '@tanstack/react-query'; import type { ReactNode } from 'react'; export const load = queryOptions({ queryKey: ['home'] });`
        },
        true
      )
    ).toStrictEqual([]);
  }
);

test.unit.stable(
  'presentation permits shadowed names and prop callbacks',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lintRule(
        { assert },
        'web-presentation-purity',
        {
          'apps/client/src/pages/home/page.view.tsx': `
      export function PageView({ document, onClick }) {
        return <button onClick={onClick}>{document.title}</button>;
      }
    `
        },
        true
      )
    ).toStrictEqual([]);
  }
);
