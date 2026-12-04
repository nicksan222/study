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
import { ModuleFinder } from '@nestjs/schematics/dist/utils/module.finder.js';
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
    if (!options.name) throw new SchematicsException('Option (name) is required.');

    const sourceRoot = normalize(options.sourceRoot ?? 'src');
    const location = new NameParser().parse({ name: options.name, path: options.path });
    const name = strings.dasherize(location.name);
    const parent = location.path.replace(/^\//, '');
    const feature = type === 'repository' ? name : parent.split('/').filter(Boolean).at(-1);

    if (!feature) throw new SchematicsException(`Name the feature: <feature>/${name}.`);

    const folder =
      type === 'repository' ? join(normalize(parent), name) : join(normalize(parent), `${type}s`);
    const path = join(sourceRoot, folder);
    const depth =
      path.split('/').filter(Boolean).length - sourceRoot.split('/').filter(Boolean).length;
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
