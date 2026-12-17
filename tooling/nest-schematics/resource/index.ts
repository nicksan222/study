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
import { formatFiles } from '@nestjs/schematics/dist/utils/format-files.rule.js';
import {
  ModuleFinder,
  moduleNotFoundWarning
} from '@nestjs/schematics/dist/utils/module.finder.js';

import { register } from '../provider.factory.ts';
import type { ProviderOptions } from '../provider.factory.ts';

interface ResourceOptions extends ProviderOptions {
  readonly format?: boolean;
  readonly spec?: boolean;
  readonly specFileSuffix?: string;
}

/**
 * Compose the native Nest providers for an RPC resource, register its repository and expose the
 * feature through its `index.ts` entry and `#<feature>` package import.
 */
export function main(options: ResourceOptions): Rule {
  const { name, path, sourceRoot, skipImport, format, spec, specFileSuffix } = options;
  const location = { name, path, sourceRoot };
  const generation = { ...location, skipImport: true };
  const provider = { ...generation, spec: false };
  const feature = strings.dasherize(name);
  const featureFolder = join(normalize(`/${sourceRoot ?? 'src'}`), feature);
  const featureModule = join(featureFolder, `${feature}.module.ts`);

  return chain([
    skipImport
      ? noop()
      : (tree, context) => {
          const parent = new ModuleFinder(tree).find({ name: feature, path: featureFolder });

          if (parent) {
            register(tree, parent, featureFolder, feature, 'module', 'imports');
            // Other modules reach the feature only through its package import.
            tree.overwrite(
              parent,
              tree
                .readText(parent)
                .replace(`from './${feature}/${feature}.module.ts';`, `from '#${feature}';`)
            );

            return tree;
          }

          context.logger.warn(moduleNotFoundWarning(feature));

          return tree;
        },
    externalSchematic('@nestjs/schematics', 'module', generation),
    externalSchematic('@nestjs/schematics', 'service', provider),
    externalSchematic('@nestjs/schematics', 'controller', provider),
    (tree) => register(tree, featureModule, featureFolder, feature, 'service', 'providers'),
    (tree) => register(tree, featureModule, featureFolder, feature, 'controller', 'controllers'),
    schematic('repository', location),
    (tree) => {
      const errors = join(featureFolder, 'errors.ts');

      if (!tree.exists(errors)) tree.create(errors, 'export {};\n');

      return tree;
    },
    (tree) => {
      const name = strings.classify(feature);

      tree.create(
        join(featureFolder, 'index.ts'),
        `export { ${name}Module } from './${feature}.module.ts';\n` +
          `export { ${name}Service } from './${feature}.service.ts';\n`
      );

      if (!tree.exists('/package.json')) return tree;

      const manifest = JSON.parse(tree.readText('/package.json'));
      const entry = `.${featureFolder}/index.ts`;

      manifest.imports = { ...manifest.imports, [`#${feature}`]: entry };
      tree.overwrite('/package.json', `${JSON.stringify(manifest, null, 2)}\n`);

      return tree;
    },
    spec
      ? mergeWith(
          apply(url('./files'), [
            applyTemplates({ ...strings, name: feature, specFileSuffix: specFileSuffix ?? 'spec' }),
            move(featureFolder)
          ])
        )
      : noop(),
    format ? formatFiles() : noop()
  ]);
}
