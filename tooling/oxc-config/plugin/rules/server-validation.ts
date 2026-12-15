/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Server validation lives in classes: Nest pipes for handler input, owners for values. │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A module-level validate/assert/require/ensure/check/verify function that throws, such as │
 * │ `validateLink(url)`. Where pipes live and look is study/input-pipes.                     │
 * │ A loose guard can be skipped by any caller; a pipe runs on every request through         │
 * │ `@Input(new LinkInputPipe())`, and a class keeps the rule beside the value it accepts.   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // sources/pipes/link-input.pipe.ts                                                    │
 * │   export class LinkInputPipe implements PipeTransform<AddLinkInput, AddLinkInput> {      │
 * │     transform(input: AddLinkInput) {                                                     │
 * │       return { ...input, url: WebLink.parse(input.url).address };                        │
 * │     }                                                                                    │
 * │   }                                                                                      │
 * │   // sources/support/web-link.ts                                                         │
 * │   export class WebLink { static parse(address: string): WebLink { ... throw ... } }      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   export function validateLink(url: string) { if (!ok(url)) throw invalidInput(); }      │
 * │   export const linkPipe = new StandardSchemaValidationPipe({ ... });                     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { serverSource } from '../application-layout.ts';

/** Verbs that name a check: validate, assert, require(d), ensure, check(ed), verify. */
const validatorName = /^(?:validat|assert|requir|ensur|check|verif)/;

const looseGuard = (name: string) =>
  `${name} is a loose validator. Accept handler input in a PipeTransform class under pipes/, ` +
  'parse values with a static method of the class that owns them, or make the guard a method ' +
  'of the service or repository that relies on it.';

const nestedScope = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ClassDeclaration',
  'ClassExpression'
]);

/** Whether a function body throws on its own path, ignoring nested functions and classes. */
function throws(node: any): boolean {
  if (node === null || typeof node !== 'object') return false;

  if (Array.isArray(node)) return node.some(throws);

  if (node.type === 'ThrowStatement') return true;

  if (nestedScope.has(node.type)) return false;

  for (const key in node) {
    if (key === 'parent' || key === 'type') continue;

    if (throws(node[key])) return true;
  }

  return false;
}

function bodyThrows(fn: any): boolean {
  const body = fn.body;

  return body?.type === 'BlockStatement' ? throws(body.body) : throws(body);
}

/** Module-level functions: declarations and `const name = () => {}` bindings. */
function moduleFunctions(statement: any): { node: any; name: string; fn: any }[] {
  const declaration =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
      ? statement.declaration
      : statement;

  if (declaration?.type === 'FunctionDeclaration' && declaration.id)
    return [{ node: declaration, name: declaration.id.name, fn: declaration }];

  if (declaration?.type !== 'VariableDeclaration') return [];

  return declaration.declarations
    .filter(
      (declarator: any) =>
        (declarator.init?.type === 'ArrowFunctionExpression' ||
          declarator.init?.type === 'FunctionExpression') &&
        declarator.id.type === 'Identifier'
    )
    .map((declarator: any) => ({
      node: declarator,
      name: declarator.id.name,
      fn: declarator.init
    }));
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = serverSource(context.filename);

    if (path === null) return {};

    return {
      Program(node: any) {
        for (const statement of node.body)
          for (const { node: reported, name, fn } of moduleFunctions(statement))
            if (validatorName.test(name) && bodyThrows(fn))
              context.report({ node: reported, message: looseGuard(name) });
      }
    };
  }
});
