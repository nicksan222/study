/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep feature controllers thin: one injected feature service and no local recovery. │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A feature controller injecting anything other than its own feature service, and          │
 * │ `try` statements in controllers. Failures propagate to the shared exception filter.      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/notes/notes.controller.ts                                           │
 * │   constructor(private readonly notes: NotesService) {}                                   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   constructor(private readonly database: DatabaseService) {}                             │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, pathBelow, resolveRelative, withoutExtension } from '../application-layout.ts';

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

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/src/');

    if (path === null || !path.endsWith('.controller.ts')) return {};

    const feature = featureOf(path);

    if (feature === undefined) return {};

    const service = `${feature}/${feature}.service`;
    const serviceBindings = new Set<string>();
    const injectMessage = `Controllers inject only ${feature}.service.ts from their own feature.`;

    return {
      ImportDeclaration(node: any) {
        const source = node.source?.value;

        if (node.importKind === 'type' || typeof source !== 'string' || !source.startsWith('.'))
          return;

        if (withoutExtension(resolveRelative(path, source)) !== service) return;

        for (const specifier of node.specifiers ?? [])
          if (specifier.type === 'ImportSpecifier' && specifier.importKind !== 'type')
            serviceBindings.add(specifier.local.name);
      },
      TryStatement(node: any) {
        context.report({
          node,
          message: 'Controllers let failures reach the exception filter; do not use try.'
        });
      },
      'MethodDefinition[kind="constructor"]:exit'(node: any) {
        const parameters = node.value?.params ?? [];

        if (parameters.length > 1)
          context.report({ node, message: 'A feature controller injects at most one service.' });

        for (const parameter of parameters)
          if (!injectsService(parameter, serviceBindings))
            context.report({ node: parameter, message: injectMessage });
      }
    };
  }
});
