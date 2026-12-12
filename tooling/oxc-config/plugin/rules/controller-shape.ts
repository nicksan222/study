/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep feature controllers thin: injected feature services and no local recovery. │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A feature controller injecting anything other than its own feature service, and          │
 * │ `try` statements in controllers. Failures propagate to the shared exception filter.      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/notes/notes.controller.ts                                           │
 * │   constructor(private readonly notes: NotesService) {}                                   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   constructor(private readonly database: DatabaseService) {}                             │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import {
  featureOf,
  kebab,
  pathBelow,
  resolveRelative,
  withoutExtension
} from '../application-layout.ts';

function parameterType(parameter: any): any {
  const binding = parameter?.type === 'TSParameterProperty' ? parameter.parameter : parameter;

  return binding?.typeAnnotation?.typeAnnotation;
}

/** An undecorated constructor parameter typed as a class imported from the feature service. */
function injectsService(parameter: any, serviceBindings: ReadonlySet<string>): boolean {
  if ((parameter.decorators ?? []).length > 0) return false;

  const type = parameterType(parameter);

  return (
    type?.type === 'TSTypeReference' &&
    type.typeName?.type === 'Identifier' &&
    serviceBindings.has(type.typeName.name)
  );
}

function delegatesToService(node: any, bindings: ReadonlySet<string>): boolean {
  const statements = node.value.body.body;

  if (statements.length !== 1) return false;

  const statement = statements[0];
  const call = statement.argument ?? statement.expression;

  if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return false;

  const target = call.callee.object;

  return (
    target.type === 'MemberExpression' &&
    target.object.type === 'ThisExpression' &&
    bindings.has(target.property.name)
  );
}

function runtimeService(specifier: any): boolean {
  return (
    specifier.type === 'ImportSpecifier' &&
    specifier.importKind !== 'type' &&
    specifier.imported.name.endsWith('Service')
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null || !path.endsWith('.controller.ts')) return {};

    const feature = featureOf(path);

    if (feature === undefined) return {};

    const service = new RegExp(`^${feature}/(?:${kebab}/)*${kebab}\\.service$`);
    const serviceFields = new Set<string>();
    const serviceBindings = new Set<string>();
    const injectMessage = `Controllers inject services owned by the ${feature} feature.`;

    return {
      ImportDeclaration(node: any) {
        const source = node.source?.value;

        if (node.importKind === 'type' || typeof source !== 'string' || !source.startsWith('.'))
          return;

        if (!service.test(withoutExtension(resolveRelative(path, source)))) return;

        for (const specifier of node.specifiers ?? [])
          if (runtimeService(specifier)) serviceBindings.add(specifier.local.name);
      },
      'ClassBody:exit'(node: any) {
        const contract = node.parent.decorators?.some(
          (decorator: any) => decorator.expression?.callee?.name === 'Contract'
        );

        if (!contract) return;

        for (const member of node.body) {
          if (
            member.kind === 'method' &&
            member.value.body &&
            !delegatesToService(member, serviceFields)
          )
            context.report({
              node: member,
              message: 'A contract controller method delegates directly to its feature service.'
            });
        }
      },
      TryStatement(node: any) {
        context.report({
          node,
          message: 'Controllers let failures reach the exception filter; do not use try.'
        });
      },
      'MethodDefinition[kind="constructor"]:exit'(node: any) {
        for (const parameter of node.value?.params ?? [])
          if (!injectsService(parameter, serviceBindings))
            context.report({ node: parameter, message: injectMessage });
          else serviceFields.add((parameter.parameter ?? parameter).name);
      }
    };
  }
});
