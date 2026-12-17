/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep test environment variables in one typed catalog.                              │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents a catalog that the harness cannot type, and tests that read a catalogued        │
 * │ variable directly and so skip its early, explained failure.                              │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // tooling/testing/environment/catalog.ts                                              │
 * │   export const testVariables = { TOKEN: 'What to set it to.' } as const;                 │
 * │   const { TOKEN } = requireEnvironment('TOKEN');                                         │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   const token = process.env.TOKEN;                                                       │
 * │   export const testVariables = { b: '', A: `${value}` };                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { testVariables } from '@study/tooling/testing/environment';
import { defineRule } from 'vite-plus/lint/plugins';

import { propertyName } from '../syntax.ts';

const catalogued = new Set(Object.keys(testVariables));

const variableName = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

const shape =
  'The test environment catalog is one `export const testVariables = { ... } as const;`.';

function isEnvironment(node: any) {
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    propertyName(node.property) === 'env' &&
    node.object.type === 'Identifier' &&
    ['process', 'Bun'].includes(node.object.name)
  );
}

function isConstObject(node: any) {
  return (
    node?.type === 'TSAsExpression' &&
    node.typeAnnotation.type === 'TSTypeReference' &&
    node.typeAnnotation.typeName.name === 'const' &&
    node.expression.type === 'ObjectExpression'
  );
}

/** The object literal of `export const testVariables = { ... } as const`, the file's only statement. */
function catalogObject(program: any) {
  if (program.body.length !== 1) return null;

  const [statement] = program.body;
  const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : null;

  if (declaration?.kind !== 'const' || declaration.declarations.length !== 1) return null;

  const [{ id, init }] = declaration.declarations;

  return id.name === 'testVariables' && isConstObject(init) ? init.expression : null;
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
      context.report({ node: entry, message: 'Name each test variable in UPPER_SNAKE_CASE.' });
    else if (name <= previous)
      context.report({ node: entry, message: `List ${name} in alphabetical order.` });
    else previous = name;

    if (!isDescription(entry.value))
      context.report({
        node: entry,
        message: 'Describe each test variable with a non-empty string literal.'
      });
  }
}

/** The catalogued variable a `process.env` or `Bun.env` read names, if any. */
function catalogedRead(node: any) {
  if (!isEnvironment(node.object) || (node.computed && node.property.type !== 'Literal'))
    return null;

  const name = propertyName(node.property);
  const { parent } = node;
  const written =
    (parent.type === 'AssignmentExpression' && parent.left === node) ||
    (parent.type === 'UnaryExpression' && parent.operator === 'delete');

  return name && catalogued.has(name) && !written ? name : null;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');

    if (path.endsWith('/tooling/testing/environment/catalog.ts'))
      return { Program: (program: any) => checkCatalog(context, program) };

    if (path.endsWith('/tooling/testing/environment.ts')) return {};

    const report = (node: any, name: string) =>
      context.report({
        node,
        message: `Read ${name} with requireEnvironment or optionalEnvironment from @study/tooling/testing/environment.`
      });

    return {
      MemberExpression(node: any) {
        const name = catalogedRead(node);

        if (name) report(node, name);
      },
      VariableDeclarator(node: any) {
        if (node.id.type !== 'ObjectPattern' || !isEnvironment(node.init)) return;

        for (const entry of node.id.properties) {
          const name = entry.type === 'Property' ? propertyName(entry.key) : null;

          if (name && catalogued.has(name)) report(entry, name);
        }
      }
    };
  }
});
