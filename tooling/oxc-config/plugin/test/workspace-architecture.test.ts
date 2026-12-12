import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import {
  dependencyIdentity,
  workspaceArchitecture
} from '#tooling/oxc-config/workspace-architecture';

import { runtimeFamily } from '../forbidden-package-policy.ts';

const valid = {
  'packages/server': {
    name: '@study/server',
    dependencies: {
      '@nestjs/ai': '1.0.0',
      ai: '7.1.0',
      'drizzle-orm': '1.0.0-rc.5'
    },
    devDependencies: { 'drizzle-kit': '1.0.0-rc.5' },
    exports: {
      './api': './src/api/index.ts',
      './testing/ai-mock': './test/testing/ai-mock.ts'
    }
  }
};

test('the lockfile cannot split Zod schema identity or Drizzle instances', ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const packages = {
    zod: ['zod@4.6.7'],
    '@orpc/zod': ['@orpc/zod@1.17.3'],
    'drizzle-orm': ['drizzle-orm@1.0.0-rc.5']
  };

  expect(dependencyIdentity(packages)).toStrictEqual([]);
  assert.strictEqual(
    dependencyIdentity({
      ...packages,
      'packages/server/zod': ['zod@4.7.0'],
      'packages/server/drizzle-orm': ['drizzle-orm@1.0.0-rc.5']
    }).length,
    2
  );
});

test('workspace ownership rejects misplaced model packages and Drizzle dependencies', ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(workspaceArchitecture(valid)).toStrictEqual([]);
  const issues = workspaceArchitecture({
    ...valid,
    'packages/client': {
      name: '@study/client',
      optionalDependencies: { '@ai-sdk/openai': '4.0.129', 'drizzle-orm': '1' }
    }
  });

  assert.strictEqual(issues.length, 2, issues.join('\n'));
});

test('retired workspaces and dependency declarations are rejected', ({ expect }) => {
  expect(
    workspaceArchitecture({
      ...valid,
      'packages/contracts': { name: '@study/contracts' },
      'packages/integrations': { name: '@study/integrations' },
      'packages/testing': { name: '@study/testing' },
      'packages/client': {
        dependencies: { '@study/contracts': '*' },
        devDependencies: { '@study/integrations': '*', '@study/testing': '*' }
      }
    })
  ).toStrictEqual([
    'packages/client: @study/contracts is no longer a workspace.',
    'packages/client: @study/integrations is no longer a workspace.',
    'packages/client: @study/testing is no longer a workspace.',
    'packages/contracts: this workspace has been retired.',
    'packages/integrations: this workspace has been retired.',
    'packages/testing: this workspace has been retired.'
  ]);
});

test('the server API and test fixture have distinct export roots', ({ expect }) => {
  expect(workspaceArchitecture({})).toStrictEqual([
    'packages/server must own the public application API.'
  ]);
  expect(
    workspaceArchitecture({ 'packages/server': { ...valid['packages/server'], exports: {} } })
  ).toStrictEqual(['packages/server: expose the public application API through ./api.']);
  expect(
    workspaceArchitecture({
      'packages/server': {
        ...valid['packages/server'],
        exports: { './api': './src/bootstrap.ts', './testing/ai-mock': './src/api/ai-mock.ts' }
      }
    })
  ).toStrictEqual([
    'packages/server: ./api must target an explicit source file inside its workspace.',
    'packages/server: ./testing/ai-mock must target an explicit source file inside its workspace.'
  ]);
});

test('package manifests expose root APIs and only explicit approved facets', ({ expect }) => {
  const issues = workspaceArchitecture({
    ...valid,
    'packages/ui': {
      name: '@study/ui',
      exports: { './*': './src/components/*.tsx', './private': './src/private.ts' }
    },
    tooling: { exports: { './testing/unit': './src/unit.ts' } },
    'packages/server': {
      ...valid['packages/server'],
      exports: {
        ...valid['packages/server'].exports,
        './testing': './test/testing/create-test-app.ts',
        './testing/control': './test/testing/seed.ts',
        './private': './src/private.ts'
      }
    }
  });

  expect(issues.some((issue) => issue.includes('packages/ui'))).toBe(true);
  expect(issues).toContain(
    'tooling: ./testing/unit must target an explicit source file inside its workspace.'
  );
  expect(issues).toContain(
    'packages/server: ./testing/control must target an explicit source file inside its workspace.'
  );
  expect(issues).toContain(
    'packages/server: ./private is not an approved package export; use the package root.'
  );
});

test('packages outside the application stack are rejected in every workspace and manifest section', ({
  expect
}) => {
  const issues = workspaceArchitecture({
    ...valid,
    'packages/server': {
      ...valid['packages/server'],
      dependencies: { ...valid['packages/server'].dependencies, [runtimeFamily]: '4' },
      devDependencies: { 'class-validator': '0.14' }
    },
    'packages/theme': {
      exports: { '.': './src/index.ts' },
      peerDependencies: { [`@${runtimeFamily}/platform-bun`]: '4' },
      optionalDependencies: { 'class-transformer': '0.5' }
    }
  });

  expect(issues).toHaveLength(4);
  expect(issues.every((issue) => issue.includes('outside the application stack'))).toBe(true);
});
