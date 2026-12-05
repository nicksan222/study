import { test } from '@study/testing';

import {
  dependencyIdentity,
  workspaceArchitecture
} from '#tooling/oxc-config/workspace-architecture';

import { runtimeFamily } from '../forbidden-package-policy.ts';

const valid = {
  'apps/server': {
    name: '@study/server',
    dependencies: {
      '@nestjs/ai': '1.0.0',
      ai: '7.1.0',
      '@study/contracts': '*',
      'drizzle-orm': '1.0.0-rc.5'
    },
    devDependencies: { 'drizzle-kit': '1.0.0-rc.5' }
  },
  'packages/contracts': {
    name: '@study/contracts',
    exports: { '.': './src/index.ts' },
    dependencies: { zod: '4.6.7', '@orpc/contract': '1.17.3' }
  }
};

test.unit.stable(
  'the lockfile cannot split Zod schema identity or Drizzle instances',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const packages = {
      zod: ['zod@4.6.7'],
      '@orpc/zod': ['@orpc/zod@1.17.3'],
      'drizzle-orm': ['drizzle-orm@1.0.0-rc.5']
    };

    expect(dependencyIdentity(packages)).toStrictEqual([]);
    assert.strictEqual(
      dependencyIdentity({
        ...packages,
        'apps/server/zod': ['zod@4.7.0'],
        'apps/server/drizzle-orm': ['drizzle-orm@1.0.0-rc.5']
      }).length,
      2
    );
  }
);

test.unit.stable(
  'workspace ownership rejects misplaced model packages and Drizzle dependencies',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(workspaceArchitecture(valid)).toStrictEqual([]);
    const issues = workspaceArchitecture({
      ...valid,
      'apps/client': {
        name: '@study/client',
        optionalDependencies: { '@ai-sdk/openai': '4.0.129', 'drizzle-orm': '1' }
      }
    });

    assert.strictEqual(issues.length, 2, issues.join('\n'));
  }
);

test.unit.stable(
  'shared model mocks use the model package without owning real providers',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    expect(
      workspaceArchitecture({
        ...valid,
        'packages/testing': { exports: { '.': './src/index.ts' }, dependencies: { ai: '7.1.0' } }
      })
    ).toStrictEqual([]);

    const issues = workspaceArchitecture({
      ...valid,
      'packages/testing': {
        exports: { '.': './src/index.ts' },
        dependencies: { '@ai-sdk/openai': '4.0.129', '@nestjs/ai': '1.0.0' }
      },
      'apps/client': { dependencies: { ai: '7.1.0' } }
    });

    assert.strictEqual(issues.length, 3, issues.join('\n'));
  }
);

test.unit.stable(
  'contracts expose browser-safe explicit entrypoints and cannot gain implementation dependencies',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const issues = workspaceArchitecture({
      ...valid,
      'packages/contracts': {
        name: '@study/contracts',
        dependencies: { '@study/server': '*', '@study/ui': '*', react: '19' },
        exports: { './*': './src/*' }
      }
    });

    expect(issues.filter((issue) => issue.includes('packages/contracts'))).toHaveLength(5);
    assert.ok(
      workspaceArchitecture({ 'apps/server': valid['apps/server'] }).some((issue) =>
        issue.includes('packages/contracts')
      )
    );
  }
);

test.unit.stable(
  'package manifests expose root APIs and only explicit approved facets',
  ({ expect }) => {
    const issues = workspaceArchitecture({
      ...valid,
      'packages/ui': {
        name: '@study/ui',
        exports: { './*': './src/components/*.tsx', './private': './src/private.ts' }
      },
      'packages/testing': {
        name: '@study/testing',
        exports: { './vitest': './src/vitest.ts', './process': './src/process.ts' }
      },
      'apps/server': {
        ...valid['apps/server'],
        exports: {
          './testing': './test/testing/create-test-app.ts',
          './testing/control': './test/testing/seed.ts',
          './private': './src/private.ts'
        }
      }
    });

    expect(issues.some((issue) => issue.includes('packages/ui'))).toBe(true);
    expect(issues.some((issue) => issue.includes('packages/testing'))).toBe(true);
    expect(issues).toContain(
      'apps/server: ./testing/control must target an explicit source file inside its workspace.'
    );
    expect(issues).toContain(
      'apps/server: ./private is not an approved package export; use the package root.'
    );
  }
);

test.unit.stable(
  'packages outside the application stack are rejected in every workspace and manifest section',
  ({ expect }) => {
    const issues = workspaceArchitecture({
      ...valid,
      'apps/server': {
        ...valid['apps/server'],
        dependencies: { ...valid['apps/server'].dependencies, [runtimeFamily]: '4' },
        devDependencies: { 'class-validator': '0.14' }
      },
      'packages/testing': {
        exports: { '.': './src/index.ts' },
        peerDependencies: { [`@${runtimeFamily}/platform-bun`]: '4' },
        optionalDependencies: { 'class-transformer': '0.5' }
      }
    });

    expect(issues).toHaveLength(4);
    expect(issues.every((issue) => issue.includes('outside the application stack'))).toBe(true);
  }
);
