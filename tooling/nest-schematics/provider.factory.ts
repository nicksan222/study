//! Shared rule for Study's provider schematics: renders the file where the server layout puts
//! it, registers the class in the feature module's `providers` and imports it with a `.ts`
//! specifier. `agent`, `tool` and `workflow` take `<feature>/<name>` and write
//! `<feature>/<role>s/<name>.<role>.ts`; `repository` takes `<feature>` and writes
//! `<feature>/<feature>.repository.ts`.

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
import { NameParser } from '@nestjs/schematics/dist/utils/name.parser.js';

export interface ProviderOptions {
  readonly name: string;
  readonly path?: string;
  readonly sourceRoot?: string;
  readonly skipImport?: boolean;
}

/** The file and class suffix, and whether the file lives in the feature's role folder. */
export function providerSchematic(
  type: 'agent' | 'tool' | 'workflow' | 'repository'
): (options: ProviderOptions) => Rule {
  return (options) => {
    const sourceRoot = normalize(`/${options.sourceRoot ?? 'src'}`);
    const { name, feature } = providerNames(type, options);
    const repository = type === 'repository';
    const featureFolder = join(sourceRoot, feature);
    const module = join(featureFolder, `${feature}.module.ts`);
    const path = repository ? featureFolder : join(featureFolder, `${type}s`);
    const values = {
      ...strings,
      name,
      feature,
      core: repository ? '../core' : '../../core'
    };

    return chain([
      (tree: Tree) => {
        if (!tree.exists(module))
          throw new SchematicsException(`Create ${module} before generating its providers.`);

        return tree;
      },
      mergeWith(apply(url('./files'), [applyTemplates(values), move(path)])),
      (tree: Tree) => (options.skipImport ? tree : register(tree, module, path, name, type))
    ]);
  };
}

function providerNames(type: string, options: ProviderOptions) {
  if (!options.name) throw new SchematicsException('Option (name) is required.');

  const location = new NameParser().parse({ name: options.name, path: options.path });
  const name = strings.dasherize(location.name);
  const parent = location.path.replace(/^\//, '');

  if (type === 'repository') {
    if (parent !== '' || !isKebabCase(name))
      throw new SchematicsException('Use <feature> to name a repository.');

    return { name, feature: name };
  }

  if (!isKebabCase(name) || !isKebabCase(parent))
    throw new SchematicsException(`Use <feature>/<name> to name a ${type}.`);

  return { name, feature: parent };
}

function isKebabCase(name: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

function register(tree: Tree, module: Path, path: Path, name: string, type: string): Tree {
  const declared: string = new ModuleDeclarator().declare(tree.readText(module), {
    name,
    path,
    module,
    type,
    metadata: 'providers',
    isEsm: true
  });

  const lines = declared.split('\n');
  const index = lines.findIndex((line) => line.endsWith(`/${name}.${type}.js';`));

  if (index < 0) throw new SchematicsException(`Could not import ${name} into ${module}.`);

  const statement = lines.splice(index, 1)[0]?.replace(/\.js';$/, ".ts';") ?? '';
  const target = specifier(statement);
  const relative = lines.flatMap((line, at) =>
    /^import .* from '\.{1,2}\//.test(line) ? [at] : []
  );
  // Relative imports form one group after the package imports, sorted by specifier.
  const next = relative.find((at) => specifier(lines[at] ?? '') > target);

  if (next !== undefined) lines.splice(next, 0, statement);
  else if (relative.length > 0) lines.splice((relative.at(-1) ?? 0) + 1, 0, statement);
  else lines.splice(index, 0, '', statement);

  tree.overwrite(module, lines.join('\n'));

  return tree;
}

function specifier(statement: string): string {
  return /from '([^']+)'/.exec(statement)?.[1] ?? '';
}
