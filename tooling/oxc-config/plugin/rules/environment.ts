/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep every environment variable in one typed catalog, read through @study/env.     │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A catalog that @study/env cannot type, and any other module that touches `process.env`   │
 * │ or `Bun.env` directly and so skips the catalog and its early, explained failure.         │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/env/src/catalog.ts                                                         │
 * │   export const variables = { TOKEN: 'What to set it to.' } as const;                     │
 * │   const { TOKEN } = requireEnvironment('TOKEN');                                         │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   const token = process.env.TOKEN;                                                       │
 * │   const child = { ...Bun.env, TOKEN: token };                                            │
 * │   export const variables = { b: '', A: `${value}` };                                     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { stringLiteral } from '../lexical-bindings.ts';
import { declarations, propertyName } from '../syntax.ts';
import { nativeGlobal } from './native-global.ts';

const message =
  'Read and set environment variables with requireEnvironment, optionalEnvironment, ' +
  'setEnvironment or inheritedEnvironment from @study/env.';

const variableName = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

const shape = 'The environment catalog is one `export const variables = { ... } as const;`.';

function isConstObject(node: any) {
  return (
    node?.type === 'TSAsExpression' &&
    node.typeAnnotation.type === 'TSTypeReference' &&
    node.typeAnnotation.typeName.name === 'const' &&
    node.expression.type === 'ObjectExpression'
  );
}

/** The object literal of `export const variables = { ... } as const`, the file's only statement. */
function catalogObject(program: any) {
  if (program.body.length !== 1) return null;

  const [statement] = program.body;
  const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : null;

  if (declaration?.kind !== 'const' || declaration.declarations.length !== 1) return null;

  const [{ id, init }] = declaration.declarations;

  return id.name === 'variables' && isConstObject(init) ? init.expression : null;
}

const isDescription = (value: any) =>
  value?.type === 'Literal' && typeof value.value === 'string' && value.value.trim() !== '';

function entryName(entry: any) {
  const name = entry.type === 'Property' && !entry.computed ? propertyName(entry.key) : null;

  return name && variableName.test(name) ? name : null;
}

function checkCatalog(context: any, program: any) {
  const catalog = catalogObject(program);

  if (!catalog) return context.report({ node: program.body[0] ?? program, message: shape });

  let previous = '';

  for (const entry of catalog.properties) {
    const name = entryName(entry);

    if (!name)
      context.report({
        node: entry,
        message: 'Name each environment variable in UPPER_SNAKE_CASE.'
      });
    else if (name <= previous)
      context.report({ node: entry, message: `List ${name} in alphabetical order.` });
    else previous = name;

    if (!isDescription(entry.value))
      context.report({
        node: entry,
        message: 'Describe each environment variable with a non-empty string literal.'
      });
  }
}

function environmentProperty(key: any, computed: boolean): boolean {
  return (computed ? stringLiteral(key) : propertyName(key)) === 'env';
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');

    if (path.endsWith('/packages/env/src/catalog.ts'))
      return { Program: (program: any) => checkCatalog(context, program) };

    if (path.includes('/packages/env/src/')) return {};

    const bindings = declarations(context);
    const environmentObject = (node: any) => {
      const owner = nativeGlobal(bindings, node);

      return owner === 'process' || owner === 'Bun';
    };

    return {
      MemberExpression(node: any) {
        if (environmentProperty(node.property, node.computed) && environmentObject(node.object))
          context.report({ node, message });
      },
      VariableDeclarator(node: any) {
        if (
          node.id?.type === 'ObjectPattern' &&
          node.id.properties.some((property: any) =>
            environmentProperty(property.key, property.computed)
          ) &&
          environmentObject(node.init)
        )
          context.report({ node, message });
      }
    };
  }
});
