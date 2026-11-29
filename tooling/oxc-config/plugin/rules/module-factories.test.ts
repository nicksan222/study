import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

async function lint(
  { assert: assertions }: Pick<test.unit.Context, 'assert'>,
  files: Record<string, string>
) {
  const assert: test.Assert = assertions;

  const sources = Object.fromEntries(
    Object.entries(files).map(([path, source]) => [`apps/server/src/features/${path}`, source])
  );

  return (await lintRulePaths({ assert }, 'module-factories', sources)).map((path) =>
    path.slice('apps/server/src/features/'.length)
  );
}

test.unit.stable(
  'only canonical factory results and their service layers are public',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lint(
        { assert },
        {
          'alpha/service/index.ts': String.raw`import { defineService as create } from "#server/platform/definitions/define-service";
const alias = create;
function helper() {}
const service = alias("study/Alpha", make);
export { service as Alpha };
export const layer = service.layer;`,
          'beta/index.ts': String.raw`import * as api from "#server/platform/definitions/define-service";
const alias = api;
export const Beta = alias.defineService("study/Beta", make);
export { BetaStore } from "./store.ts";`,
          'gamma/store/index.ts': String.raw`import { defineStore as store } from "#server/platform/definitions/define-store";
export default store({ make: ({ db }) => ({ queries: {}, mutations: {} }) });`,
          'delta/store/index.ts': 'export function query() {}',
          'epsilon/index.ts': "export { query } from './store/query.ts';",
          'zeta/store/index.ts': 'const one = two; const two = one; export { one };',
          'eta/store/query.ts': 'export function query() {}',
          'theta/service/index.ts': String.raw`import { defineService } from "#server/platform/definitions/define-service";
function make(defineService) {
  return defineService("study/Theta", x);
}
export const Theta = make(fake);`,
          'iota/store/index.ts': String.raw`import { defineStore } from "#server/platform/definitions/define-store";
export const Store = defineStore({ make: ({ db }) => ({ queries: {}, mutations: {} }) });
export const bad = () => 1;`,
          'kappa/index.ts': "export * from './store/queries.ts';",
          'lambda/index.ts': "export { type Input } from './store/query.ts';"
        }
      )
    ).toStrictEqual([
      'beta/index.ts',
      'delta/store/index.ts',
      'epsilon/index.ts',
      'iota/store/index.ts',
      'kappa/index.ts',
      'theta/service/index.ts',
      'zeta/store/index.ts'
    ]);
  }
);

test.unit.stable(
  'publishes named operations directly from the owning service folder',
  async ({ expect, assert: assertions }) => {
    expect(
      await lint(
        { assert: assertions },
        {
          'projects/index.ts':
            "export { Projects } from './service/index.ts'; export { rename } from './service/rename.ts';",
          'notes/index.ts': "export { saveBody as save } from './service/draft/body.ts';",
          'legacy/service.ts': "export { rename } from './service/rename.ts';",
          'foreign/index.ts': "export { rename } from '../projects/service/rename.ts';",
          'legacy-root/index.ts': "export { write } from './legacy-root.service.ts';",
          'private/index.ts': "export { read } from './store/read.ts';",
          'wildcard/index.ts': "export * from './service/write.ts';"
        }
      )
    ).toStrictEqual([
      'foreign/index.ts',
      'legacy-root/index.ts',
      'legacy/service.ts',
      'private/index.ts',
      'wildcard/index.ts'
    ]);
  }
);

test.unit.stable(
  'store entry requires an exported factory even when it contains only private helpers',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lint(
        { assert },
        {
          'alpha/store/index.ts': 'function helper() { return 1; }',
          'beta/store/index.ts': 'export type Input = string;',
          'gamma/store/query.ts': 'function helper() { return 1; }'
        }
      )
    ).toStrictEqual(['alpha/store/index.ts', 'beta/store/index.ts']);
  }
);

test.unit.stable(
  'nested entry modules cannot avoid canonical construction',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lint(
        { assert },
        {
          'sources/nested/store.ts': 'export const db = {};',
          'sources/nested/service.ts': 'export const Sources = {};'
        }
      )
    ).toStrictEqual(['sources/nested/service.ts', 'sources/nested/store.ts']);
  }
);

test.unit.stable(
  'service entries construct tags while ordinary operations live in service modules',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lint(
        { assert },
        {
          'auth/service/index.ts': String.raw`import { defineService } from "#server/platform/definitions/define-service";
export const Auth = defineService("study/Auth", make);`,
          'auth/service/snapshot.ts':
            'export const sanitizeBackup = (tx) => tx.store(Store).sanitize(undefined);',
          'sources/service/index.ts': String.raw`import { defineService } from "#server/platform/definitions/define-service";
export const Sources = defineService("study/Sources", make);
export const validateBackup = (tx) => tx.store(Store).validate(undefined);`
        }
      )
    ).toStrictEqual(['sources/service/index.ts']);
  }
);

test.unit.stable(
  'native generator functions must still be registered workflow handlers',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lintRulePaths({ assert }, 'module-factories', {
        'apps/server/src/features/notes/workflows/good.ts': String.raw`import { Effect as E } from "effect";
import { defineWorkflowHandler as register } from "#server/platform/definitions/define-workflow-handler";
export const run = E.fnUntraced(function* () {
  yield* work;
});
export const registration = register(workflow, { execute: run, triggers: [] });`,
        'apps/server/src/features/notes/workflows/bad.ts': String.raw`import { Effect as E } from "effect";
export const run = E.fnUntraced(function* () {
  yield* work;
});`
      })
    ).toStrictEqual(['apps/server/src/features/notes/workflows/bad.ts']);
  }
);

test.unit.stable(
  'workflow indexes collect registrations while execution helpers stay private',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      await lint(
        { assert },
        {
          'notes/workflows/index.ts': `export { noteReplyWorkflow, noteReplyHandler, noteReplyRegistration } from './reply.ts';`,
          'notes/workflows/internal/context.ts': `export function prepareContext() { return {}; }`,
          'sources/workflows/index.ts': `export { prepareContext } from './internal/context.ts';`,
          'pages/workflows/index.ts': `export { noteReplyRegistration } from '../../notes/workflows/reply.ts';`,
          'materials/workflows/index.ts': `export * from './generation.ts';`,
          'learning/workflows/grading.ts': `export function unregistered() { return {}; }`
        }
      )
    ).toStrictEqual([
      'learning/workflows/grading.ts',
      'materials/workflows/index.ts',
      'pages/workflows/index.ts',
      'sources/workflows/index.ts'
    ]);
  }
);
