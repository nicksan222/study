//! Shared rule for Study's provider schematics: renders a flat file next to the feature module,
//! registers the class in that module's `providers` and imports it with a `.ts` specifier.

import { join, normalize, strings } from '@angular-devkit/core';
import type { Path } from '@angular-devkit/core';
import {
  apply,
  applyTemplates,
  chain,
  mergeWith,
  move,
  SchematicsException,
  url
} from '@angular-devkit/schematics';
import type { Rule, Tree } from '@angular-devkit/schematics';
import { ModuleDeclarator } from '@nestjs/schematics/dist/utils/module.declarator.js';
import { ModuleFinder } from '@nestjs/schematics/dist/utils/module.finder.js';
import { NameParser } from '@nestjs/schematics/dist/utils/name.parser.js';

export interface ProviderOptions {
  readonly name: string;
  readonly path?: string;
  readonly sourceRoot?: string;
  readonly skipImport?: boolean;
}

/** `agent`, `tool`, `workflow` or `repository`: the file suffix and the class name suffix. */
export function providerSchematic(type: string): (options: ProviderOptions) => Rule {
  return (options) => {
    if (!options.name) throw new SchematicsException('Option (name) is required.');

    const sourceRoot = normalize(options.sourceRoot ?? 'src');
    const location = new NameParser().parse({ name: options.name, path: options.path });
    const name = strings.dasherize(location.name);
    const path = join(sourceRoot, location.path.replace(/^\//, ''));
    const depth = path.split('/').filter(Boolean).length - sourceRoot.split('/').filter(Boolean).length;
    const feature = path.split('/').filter(Boolean).at(-1) ?? name;
    const values = {
      ...strings,
      name,
      feature,
      core: depth === 0 ? './core' : `${'../'.repeat(depth)}core`
    };

    return chain([
      mergeWith(apply(url('./files'), [applyTemplates(values), move(path)])),
      (tree: Tree) => (options.skipImport ? tree : register(tree, path, name, type))
    ]);
  };
}

function register(tree: Tree, path: Path, name: string, type: string): Tree {
  const module = new ModuleFinder(tree).find({ name, path });

  if (!module) throw new SchematicsException(`No module found above ${path} to register ${name}.`);

  const declared: string = new ModuleDeclarator().declare(tree.readText(module), {
    name,
    path,
    module,
    type,
    metadata: 'providers',
    isEsm: true
  });

  const lines = declared.replace(`/${name}.${type}.js';`, `/${name}.${type}.ts';`).split('\n');
  const inserted = lines.findIndex((line) => line.endsWith(`/${name}.${type}.ts';`));

  // Package imports and relative imports are separate groups.
  if (inserted > 0 && /from '[^.]/.test(lines[inserted - 1] ?? '')) lines.splice(inserted, 0, '');

  tree.overwrite(module, lines.join('\n'));

  return tree;
}
