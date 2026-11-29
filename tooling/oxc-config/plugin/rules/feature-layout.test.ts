import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'requires canonical feature role folders and bound resource APIs',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/old.store.ts': 'export const x = 1;',
      'src/features/a/service/nested/other.workflow.ts': 'export const x = 1;',
      'src/features/a/store/index.ts': `
        import type { Db } from '@study/db';

        import { defineStore, storeQuery } from '#server/platform/definitions/define-store';
        defineStore({ queries: {} });
        storeQuery({ run: (db, input) => input });
        function query(db: Db) {
          return db;
        }
      `,
      'src/features/b/store/read.ts': `
        import type { StoreResources } from '#server/platform/definitions/define-store';
        export function makeReads({ db }: StoreResources) {
          return { read: (clock: string) => clock };
        }
      `,
      'src/features/b/service/index.ts': 'export const x = 1;'
    });

    assert.strictEqual(diagnostics.length, 5, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'keeps feature entry exports on the public service boundary',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/a/index.ts': `export type { Item } from './store/index.ts'; export { A } from './service/index.ts';`,
      'src/features/b/service/index.ts': `import { Store } from '../store/index.ts';`,
      'src/features/c/rpc/index.ts': `import { Store } from '../store/index.ts';`
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'lets feature entrypoints export named operations and types from their service folder',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/index.ts':
        "export { A } from './service/index.ts'; export { rename } from './service/rename.ts';",
      'src/features/b/index.ts':
        "export type { Draft } from './service/draft/save.ts'; export { saveDraft as save } from './service/draft/save.ts';",
      'src/features/store/index.ts': "export { save } from './store/save.ts';",
      'src/features/foreign/index.ts': "export { rename } from '../a/service/rename.ts';",
      'src/features/platform/index.ts': "export { read } from '#server/platform/read.ts';",
      'src/features/wildcard/index.ts': "export * from './service/save.ts';",
      'src/features/default/index.ts': "export { save as default } from './service/save.ts';",
      'src/features/empty/index.ts': "export {} from './service/save.ts';"
    });

    assert.strictEqual(diagnostics.length, 6, JSON.stringify(diagnostics));

    for (const path of ['store', 'foreign', 'platform', 'wildcard', 'default', 'empty'])
      assert.ok(
        diagnostics.some((diagnostic) => diagnostic.filename.endsWith(`/${path}/index.ts`))
      );
  }
);

test.unit.stable(
  'rejects public aliases and nested entrypoint loopholes',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/index.ts': `import type { Hidden } from './service/index.ts'; export type Alias = Hidden;`,
      'src/features/b/store/nested/index.ts': `export const Store = 1;`,
      'src/features/c/store/index.ts': `
        import { defineStore, storeMutation } from '#server/platform/definitions/define-store';
        defineStore({
          make: () => ({ queries: {}, mutations: { save: storeMutation({ run(db, input) {} }) } })
        });
      `
    });

    assert.strictEqual(diagnostics.length, 3, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'detects aliased resource types without confusing domain fields',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/store/read.ts': `
        import type { Db as Database } from '@study/db';
        import type { Clock as Time } from 'effect';

        import type { StoreResources as Resources } from '#server/platform/definitions/define-store';
        function read(db: Database) {}
        function now(clock: Time.Clock) {}
        function makeReads(resources: Resources) {}
        function domain(db: string, clock: number) {}
      `
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'requires make to return bound descriptor groups',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/store/index.ts': `import { defineStore } from '#server/platform/definitions/define-store'; defineStore({make: () => ({})});`,
      'src/features/b/store/index.ts': `import { defineStore } from '#server/platform/definitions/define-store'; defineStore({make: () => ({queries: {}, mutations: {}})});`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'bound aliases preserve each persistence boundary',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const prefix = `import { defineStore, storeMutation } from '#server/platform/definitions/define-store'; import { notes, workflow_executions } from '@study/db'; defineStore({make: resources => { const {db} = resources; const alias = db; return {queries: {}, mutations: {save: storeMutation({run(input) { `;
    const suffix = ` }})}}; }});`;
    const cases: [string, string][] = [
      ['executed-query', 'alias.orm.select().from(notes);'],
      ['guarded-mutations', 'alias.orm.delete(notes).run();'],
      ['synchronous-transactions', 'alias.transaction(async () => 1);'],
      ['feature-persistence-boundary', 'alias.orm.update(notes).set({}).where(predicate).run();'],
      [
        'workflow-persistence-boundary',
        'alias.orm.update(workflow_executions).set({}).where(predicate).run();'
      ]
    ];

    for (const [rule, operation] of cases) {
      const diagnostics = await lintRule({ assert }, rule, {
        'src/features/projects/store/index.ts': prefix + operation + suffix
      });

      assert.strictEqual(diagnostics.length, 1, `${rule}: ${JSON.stringify(diagnostics)}`);
      assert.strictEqual(diagnostics[0]?.code, `study(${rule})`);
    }
  }
);

test.unit.stable(
  'resolves resource aliases and namespace types while restricting construction to stores',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/store/read.ts': `
        import type * as Storage from '@study/db';
        import type * as E from 'effect';

        import type { StoreResources as R } from '../../../platform/definitions/define-store';
        type Connection = Storage.Db;
        type Alias = Connection;
        type Resources = R;
        type Loop = Loop;
        function read(db: Alias) {}
        function now(clock: E.Clock.Clock) {}
        function makeReads({ db }: Resources) {}
        function domain(db: string, clock: number, value: Loop) {}
      `,
      'src/features/a/rpc/index.ts': `import type { StoreResources } from '../../../platform/definitions/define-store'; function makeRpc(resources: StoreResources) {}`,
      'src/features/a/agents/index.ts': `import type * as Context from '../../../runtime/context'; function agent(context: Context.ServerContext) {}`
    });

    assert.strictEqual(diagnostics.length, 4, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'respects shadowed namespace type bindings and cyclic aliases',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/a/store/read.ts': `import type * as Storage from '@study/db'; type A = B; type B = A; function read<Storage>(db: Storage, other: A) {} function real(db: Storage.Db) {}`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'current ServerContext aliases retain resource and persistence ownership',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    for (const declaration of [
      "import type { ServerContext as Context } from '#server/platform/database/context'; type Alias = Context;",
      "import type * as Database from '../../../platform/database/context'; type Alias = Database.ServerContext;"
    ]) {
      for (const [rule, body] of [
        ['feature-layout', ''],
        ['synchronous-transactions', 'ctx.transaction(async () => 1);'],
        ['feature-persistence-boundary', 'ctx.db.orm.update(notes).set({}).where(predicate).run();']
      ]) {
        const diagnostics = await lintRule({ assert }, rule, {
          'src/features/projects/store/read.ts': `${declaration} import { notes } from '@study/db'; function read(ctx: Alias) { ${body} }`
        });

        assert.strictEqual(diagnostics.length, 1, `${rule}: ${JSON.stringify(diagnostics)}`);
      }
    }
  }
);

test.unit.stable(
  'allows an optional typed bound canonical reader after the one resource parameter',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/materials/store/citations.ts': `
      import type { StoreResources } from '#server/platform/definitions/define-store';
      import { makeReads } from './reads';
      function makeCitations(resources: StoreResources, readDocument?: ReturnType<typeof makeReads>['readCanonicalDocument']) {}
    `
    });

    expect(diagnostics).toStrictEqual([]);
  }
);

test.unit.stable(
  'rejects required dependencies, untyped optional arguments and extra resource parameters',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'feature-layout', {
      'src/features/materials/store/citations.ts': `
      import type { StoreResources } from '#server/platform/definitions/define-store';
      import type { Db } from '@study/db';
      import { makeReads } from './reads';
      function makeRequired(resources: StoreResources, reader: ReturnType<typeof makeReads>['readCanonicalDocument']) {}
      function makeUntyped(resources: StoreResources, reader?) {}
      function makeResources(resources: StoreResources, second?: StoreResources) {}
      function makeDatabase(resources: StoreResources, database?: Db) {}
      function makeOpaque(resources: StoreResources, reader?: string) {}
    `
    });

    assert.strictEqual(diagnostics.length, 7, JSON.stringify(diagnostics));
  }
);
