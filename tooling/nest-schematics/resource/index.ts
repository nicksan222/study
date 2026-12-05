import { chain, externalSchematic, schematic } from '@angular-devkit/schematics';
import type { Rule, Tree } from '@angular-devkit/schematics';

import type { ProviderOptions } from '../provider.factory.ts';

interface ResourceOptions extends ProviderOptions {
  readonly format?: boolean;
  readonly spec?: boolean;
  readonly specFileSuffix?: string;
}

/** Compose the native Nest providers for an RPC resource and register its repository. */
export function main(options: ResourceOptions): Rule {
  const { name, path, sourceRoot, skipImport, format, spec, specFileSuffix } = options;
  const location = { name, path, sourceRoot };
  const provider = { ...location, format, spec, specFileSuffix };

  return chain([
    externalSchematic('@nestjs/schematics', 'module', { ...location, format, skipImport }),
    externalSchematic('@nestjs/schematics', 'service', provider),
    externalSchematic('@nestjs/schematics', 'controller', provider),
    schematic('repository', location),
    (tree: Tree) => {
      if (!spec) return;

      for (const action of tree.actions) {
        if (action.kind !== 'c' || !action.path.endsWith(`.${specFileSuffix ?? 'spec'}.ts`))
          continue;

        const source = tree
          .readText(action.path)
          .replace(
            "import { Test, TestingModule } from '@nestjs/testing';",
            "import { Test } from '@nestjs/testing';\nimport type { TestingModule } from '@nestjs/testing';\nimport { beforeEach, describe, expect, it } from 'vite-plus/test';\n"
          );

        tree.overwrite(action.path, source);
      }
    }
  ]);
}
