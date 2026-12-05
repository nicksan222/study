import { join, normalize, strings } from '@angular-devkit/core';
import {
  apply,
  applyTemplates,
  chain,
  externalSchematic,
  mergeWith,
  move,
  noop,
  schematic,
  url
} from '@angular-devkit/schematics';
import type { Rule } from '@angular-devkit/schematics';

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
  const provider = { ...location, format, spec: false };
  const feature = strings.dasherize(name);
  const featureFolder = join(normalize(sourceRoot ?? 'src'), feature);

  return chain([
    externalSchematic('@nestjs/schematics', 'module', { ...location, format, skipImport }),
    externalSchematic('@nestjs/schematics', 'service', provider),
    externalSchematic('@nestjs/schematics', 'controller', provider),
    schematic('repository', location),
    (tree) => {
      const errors = join(featureFolder, 'errors.ts');

      if (!tree.exists(errors)) tree.create(errors, 'export {};\n');

      return tree;
    },
    spec
      ? mergeWith(
          apply(url('./files'), [
            applyTemplates({ ...strings, name: feature, specFileSuffix: specFileSuffix ?? 'spec' }),
            move(featureFolder)
          ])
        )
      : noop()
  ]);
}
