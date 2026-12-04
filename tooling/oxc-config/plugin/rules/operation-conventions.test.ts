import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

test.unit.stable(
  'requires a literal scope, named make* factories and camel-case row methods',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lintRulePaths({ assert }, 'operation-conventions', {
        'apps/server/src/features/good/store/index.ts': `
          import { defineStore } from '#server/platform/definitions/define-store';
          import { makeItemRows } from './items.ts';
          export const GoodStore = defineStore('good', makeItemRows);
        `,
        'apps/server/src/features/good/store/items.ts': `
          import type { StoreResources } from '#server/platform/definitions/define-store';
          export function makeItemRows({ db }: StoreResources) {
            return { item: (id: string) => db, setItemTitle: (id: string) => id };
          }
        `,
        'apps/server/src/features/scope/store/index.ts': `
          import { defineStore as store } from '#server/platform/definitions/define-store';
          import { makeItemRows } from './items.ts';
          const scope = 'scope';
          export const ScopeStore = store(scope, makeItemRows);
        `,
        'apps/server/src/features/inline/store/index.ts': `
          import * as api from '#server/platform/definitions/define-store';
          export const InlineStore = api.defineStore('inline', ({ db }) => ({ item: () => db }));
        `,
        'apps/server/src/features/names/store/items.ts': `
          import type { StoreResources } from '#server/platform/definitions/define-store';
          export const makeItemRows = ({ db }: StoreResources) => ({ Item: () => db, item_title: () => db });
          function makeOther(value: string) {
            return { Bad: value };
          }
        `
      })
    ).toEqual([
      'apps/server/src/features/inline/store/index.ts',
      'apps/server/src/features/names/store/items.ts',
      'apps/server/src/features/names/store/items.ts',
      'apps/server/src/features/scope/store/index.ts'
    ]);
  }
);

test.unit.stable(
  'ignores stores outside production feature folders',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lintRulePaths({ assert }, 'operation-conventions', {
        'apps/server/src/features/a/store/index.test.ts': `
        import { defineStore } from '#server/platform/definitions/define-store';
        defineStore(scope, () => ({}));
      `,
        'apps/server/src/features/a/service/index.ts': `
        import { defineStore } from '#server/platform/definitions/define-store';
        export const stores = defineStore('a');
      `
      })
    ).toEqual([]);
  }
);
