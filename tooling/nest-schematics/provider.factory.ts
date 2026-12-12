//! Shared rule for Study's provider schematics: renders the file where the server layout puts
//! it, registers the class in the feature module's `providers` and imports it with a `.ts`
//! specifier. `agent`, `tool` and `workflow` take `<owner>/<name>` and write
//! `<owner>/<role>s/<name>.<role>.ts`; `repository` takes `<feature>` and writes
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
  return (options) => (tree, context) => {
    const sourceRoot = normalize(`/${options.sourceRoot ?? 'src'}`);
    const { name, owner } = providerNames(type, options);
    const repository = type === 'repository';
    const folder = join(sourceRoot, owner);
    const module = ownerModule(tree, folder, owner);
    const path = repository ? folder : join(folder, `${type}s`);
    const values = {
      ...strings,
      name,
      feature: owner.replaceAll('/', '.')
    };

    return chain([
      mergeWith(apply(url('./files'), [applyTemplates(values), move(path)])),
      (tree: Tree) =>
        options.skipImport ? tree : register(tree, module, path, name, type, 'providers')
    ])(tree, context);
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

    return { name, owner: name };
  }

  if (!isKebabCase(name) || !parent.split('/').every(isKebabCase))
    throw new SchematicsException(`Use <feature>[/<capability>...]/<name> to name a ${type}.`);

  return { name, owner: parent };
}

function isKebabCase(name: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

function ownerModule(tree: Tree, folder: Path, owner: string): Path {
  if (owner.includes('/')) {
    const modules = tree.getDir(folder).subfiles.filter((file) => file.endsWith('.module.ts'));

    if (modules.length !== 1)
      throw new SchematicsException(`Expected exactly one Nest module in ${folder}.`);

    return join(folder, modules[0]!);
  }

  const module = join(folder, `${owner}.module.ts`);

  if (!tree.exists(module))
    throw new SchematicsException(`Create ${module} before generating its providers.`);

  return module;
}

export function register(
  tree: Tree,
  module: Path,
  path: Path,
  name: string,
  type: string,
  metadata: 'imports' | 'providers' | 'controllers'
): Tree {
  const declared: string = new ModuleDeclarator().declare(tree.readText(module), {
    name,
    path,
    module,
    type,
    metadata,
    isEsm: true
  });

  const lines = declared.split('\n');
  const index = lines.findIndex((line) => line.endsWith(`/${name}.${type}.js';`));

  if (index < 0) throw new SchematicsException(`Could not import ${name} into ${module}.`);

  const statement = lines.splice(index, 1)[0]?.replace(/\.js';$/, ".ts';") ?? '';
  // Relative imports form one group after the package imports, sorted by specifier.
  const content = lines.join('\n');
  const relativeImports = [
    ...content.matchAll(
      /^import (?:[^\n{]*\{[^}]*\}|[^\n]*?)\s+from\s+['"](\.{1,2}\/[^'"]+)['"][^\n]*/gm
    )
  ];
  const target = /from '([^']+)'/.exec(statement)?.[1] ?? '';
  const next = relativeImports.find((declaration) => (declaration[1] ?? '') > target);
  const last = relativeImports.at(-1);

  if (next) {
    tree.overwrite(
      module,
      content.slice(0, next.index) + statement + '\n' + content.slice(next.index)
    );
  } else if (last) {
    const end = last.index + last[0].length;

    tree.overwrite(module, content.slice(0, end) + '\n' + statement + content.slice(end));
  } else {
    lines.splice(index, 0, '', statement);
    tree.overwrite(module, lines.join('\n'));
  }

  return tree;
}
