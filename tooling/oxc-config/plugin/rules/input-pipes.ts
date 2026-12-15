/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Request input is validated in one place: the contract schema, then Nest pipes.     │
 * │                                                                                          │
 * │ Layers:                                                                                  │
 * │   1. Shape and single-value rules: the contract schema and its *.validation.ts class.    │
 * │   2. Request rules that need code: <feature>/pipes/<name>.pipe.ts, one *Pipe class.      │
 * │   3. Rules that need stored state: the service transaction.                              │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Contract handlers that take input without `@Input(...)`; pipes passed as anything but    │
 * │ `new XPipe()` from a pipes/ module; pipe classes outside pipes/, or pipe modules that    │
 * │ export more than their one pipe; and services re-parsing a DTO input schema on a         │
 * │ parameter the contract already parsed.                                                   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   addLink(@Input(new LinkInputPipe()) input: AddLinkInput) { ... }                       │
 * │   install(@Input() input: InstallInput, @Signal() signal?: AbortSignal) { ... }          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   addLink(input: AddLinkInput) { ... }                                                   │
 * │   addLink(@Input(linkPipe) input: AddLinkInput) { ... }                                  │
 * │   rename(input: RenameInput) { const value = renameInputSchema.parse(input); ... }       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import {
  kebab,
  pascalCase,
  serverImportTarget,
  serverSource,
  withoutExtension
} from '../application-layout.ts';

const pipeModule = new RegExp(`^(?:${kebab}/)+pipes/(${kebab})\\.pipe$`);

const schemaModule = new RegExp(`(?:^|/)dto/${kebab}\\.dto$`);

/** Contract input schemas are named *InputSchema or *RequestSchema in their DTO module. */
const inputSchema = /[a-z](?:Input|Request)Schema$/;

const parses = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync']);

const typeDeclarations = new Set(['TSTypeAliasDeclaration', 'TSInterfaceDeclaration']);

const functionTypes = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression'
]);

const messages = {
  handler: 'A contract handler takes `@Input(...pipes) input` and, optionally, `@Signal() signal`.',
  pipeArgument: 'Pass a pipe as `new XPipe()` imported from a pipes/<name>.pipe.ts module.',
  pipeLocation: 'Pipes live in <feature>/pipes/<name>.pipe.ts, one exported *Pipe class each.',
  pipeExports: (name: string) =>
    `This pipe module exports exactly one class, ${name}, and may export types.`,
  pipeInjection:
    'Pipes are created with `new` and never resolved by Nest: no decorators, no injection.',
  reparse:
    'The contract already parsed this input. Read it as typed; put request rules in a pipe ' +
    'and rules that need stored state in the transaction.'
} as const;

function decoratorName(decorator: any): string | undefined {
  const expression = decorator.expression;

  return expression?.type === 'CallExpression' ? expression.callee?.name : undefined;
}

function pipeClass(node: any): boolean {
  return (
    (node.implements ?? []).some((clause: any) => clause.expression?.name === 'PipeTransform') ||
    (node.id?.name?.endsWith('Pipe') === true && node.superClass != null)
  );
}

/** The identifier at the root of `a.b.c`, or undefined for other expressions. */
function rootName(node: any): string | undefined {
  let current = node;

  while (current?.type === 'MemberExpression') current = current.object;

  return current?.type === 'Identifier' ? current.name : undefined;
}

/** Where each destructuring pattern keeps the patterns it binds. */
const patternChildren: Record<string, (pattern: any) => any[]> = {
  AssignmentPattern: (pattern) => [pattern.left],
  RestElement: (pattern) => [pattern.argument],
  TSParameterProperty: (pattern) => [pattern.parameter],
  ObjectPattern: (pattern) => pattern.properties.map((property: any) => property.value ?? property),
  ArrayPattern: (pattern) => pattern.elements
};

function boundNames(pattern: any, into: Set<string>): Set<string> {
  if (pattern?.type === 'Identifier') into.add(pattern.name);

  for (const child of patternChildren[pattern?.type]?.(pattern) ?? []) boundNames(child, into);

  return into;
}

/** The server module a value import names, or null for types and outside modules. */
function valueImportTarget(filename: string, node: any): string | null {
  const source = node.source?.value;

  if (node.importKind === 'type' || typeof source !== 'string') return null;

  return serverImportTarget(filename, source);
}

/** Pipes passed as `{ pipes: [...] }` to a parameter or method decorator. */
function decoratorPipes(call: any): any[] {
  return call.arguments
    .filter((argument: any) => argument.type === 'ObjectExpression')
    .flatMap((argument: any) => argument.properties)
    .filter((property: any) => property.key?.name === 'pipes')
    .flatMap((property: any) =>
      property.value?.type === 'ArrayExpression' ? property.value.elements : []
    );
}

/** Parameter names of the function that encloses a node. */
function enclosingParameters(node: any): Set<string> {
  let current = node.parent;

  while (current && !functionTypes.has(current.type)) current = current.parent;

  const names = new Set<string>();

  for (const parameter of current?.params ?? []) boundNames(parameter, names);

  return names;
}

function checkHandler(context: any, method: any, pipeArgument: (node: any) => void) {
  const [input, signal, ...rest] = method.value.params;
  const decoratedBy = (parameter: any, name: string) =>
    parameter.decorators?.length === 1 && decoratorName(parameter.decorators[0]) === name;

  if (input && !decoratedBy(input, 'Input'))
    context.report({ node: input, message: messages.handler });

  if (signal && !decoratedBy(signal, 'Signal'))
    context.report({ node: signal, message: messages.handler });

  for (const parameter of rest) context.report({ node: parameter, message: messages.handler });

  if (input && decoratedBy(input, 'Input'))
    for (const argument of input.decorators[0].expression.arguments) pipeArgument(argument);
}

const exportStatements = new Set([
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'ExportAllDeclaration'
]);

/** The exported class itself, when a statement is `export class X ...`. */
function exportedClass(statement: any): any {
  const declaration = statement.declaration;

  return statement.type === 'ExportNamedDeclaration' && declaration?.type === 'ClassDeclaration'
    ? declaration
    : undefined;
}

/** How a pipe module statement counts: not exported, a type, the pipe, or anything else. */
function exportRole(statement: any, expected: string): 'local' | 'type' | 'pipe' | 'other' {
  if (!exportStatements.has(statement.type)) return 'local';

  if (statement.exportKind === 'type' || typeDeclarations.has(statement.declaration?.type))
    return 'type';

  const declaration = exportedClass(statement);

  return declaration?.id?.name === expected && pipeClass(declaration) ? 'pipe' : 'other';
}

function checkPipeExports(context: any, program: any, expected: string) {
  const roles = program.body.map((statement: any) => exportRole(statement, expected));
  const message = messages.pipeExports(expected);

  roles.forEach((role: string, index: number) => {
    if (role === 'other') context.report({ node: program.body[index], message });
  });

  if (!roles.includes('other') && roles.filter((role: string) => role === 'pipe').length !== 1)
    context.report({ node: program, message });
}

function checkPipeInjection(context: any, node: any) {
  if ((node.decorators ?? []).length > 0) context.report({ node, message: messages.pipeInjection });

  const constructor = node.body.body.find((member: any) => member.kind === 'constructor');

  for (const parameter of constructor?.value.params ?? [])
    if ((parameter.decorators ?? []).length > 0)
      context.report({ node: parameter, message: messages.pipeInjection });
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = serverSource(context.filename);

    if (path === null) return {};

    const module = withoutExtension(path);
    const pipeName = pipeModule.exec(module)?.[1];
    const service = path.endsWith('.service.ts');
    const pipeImports = new Set<string>();
    const schemaImports = new Set<string>();
    const bindingsFor = (target: string) =>
      pipeModule.test(target) ? pipeImports : schemaModule.test(target) ? schemaImports : null;

    const pipeArgument = (node: any) => {
      if (node.type !== 'NewExpression' || !pipeImports.has(node.callee?.name))
        context.report({ node, message: messages.pipeArgument });
    };

    return {
      Program(node: any) {
        if (path.endsWith('.pipe.ts') && pipeName === undefined)
          context.report({ node, message: messages.pipeLocation });

        if (pipeName !== undefined) checkPipeExports(context, node, `${pascalCase(pipeName)}Pipe`);
      },
      ImportDeclaration(node: any) {
        const target = valueImportTarget(context.filename, node);
        const into = target === null ? undefined : bindingsFor(target);

        for (const specifier of node.specifiers ?? [])
          if (specifier.importKind !== 'type') into?.add(specifier.local.name);
      },
      'ClassDeclaration, ClassExpression'(node: any) {
        if (!pipeClass(node)) return;

        // A misplaced *.pipe.ts module is reported once, for the module.
        if (pipeName === undefined) {
          if (!path.endsWith('.pipe.ts')) context.report({ node, message: messages.pipeLocation });
        } else checkPipeInjection(context, node);
      },
      'ClassBody:exit'(node: any) {
        const contract = node.parent.decorators?.some(
          (decorator: any) => decoratorName(decorator) === 'Contract'
        );

        if (!contract) return;

        for (const member of node.body)
          if (member.type === 'MethodDefinition' && member.kind === 'method' && !member.static)
            checkHandler(context, member, pipeArgument);
      },
      'Decorator > CallExpression'(node: any) {
        if (node.parent.parent?.type === 'ClassDeclaration') return;

        for (const element of decoratorPipes(node)) pipeArgument(element);
      },
      CallExpression(node: any) {
        if (!service || node.callee.type !== 'MemberExpression') return;

        if (!parses.has(node.callee.property?.name)) return;

        const schema = rootName(node.callee.object) ?? '';

        if (!schemaImports.has(schema) || !inputSchema.test(schema)) return;

        const argument = rootName(node.arguments[0]);

        if (argument !== undefined && enclosingParameters(node).has(argument))
          context.report({ node, message: messages.reparse });
      }
    };
  }
});
