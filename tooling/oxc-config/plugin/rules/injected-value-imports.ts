/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep injected constructor parameter classes as value imports.                      │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ A decorated class whose constructor parameter type comes from a type-only import.        │
 * │ Decorator metadata then records Object and NestJS cannot resolve the provider.           │
 * │ Parameters with an explicit @Inject(token) do not depend on the recorded type.           │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { NotesRepository } from './notes.repository.ts';                               │
 * │   @Injectable() class NotesService { constructor(private notes: NotesRepository) {} }    │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import type { NotesRepository } from './notes.repository.ts';                          │
 * │   @Injectable() class NotesService { constructor(private notes: NotesRepository) {} }    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

const message =
  'Import injected classes as values; a type-only import erases the injection metadata.';

function injectedExplicitly(parameter: any): boolean {
  return (parameter.decorators ?? []).some((decorator: any) => {
    const callee = decorator.expression?.callee ?? decorator.expression;

    return callee?.type === 'Identifier' && callee.name === 'Inject';
  });
}

function annotatedName(parameter: any): string | undefined {
  const target = parameter.type === 'TSParameterProperty' ? parameter.parameter : parameter;
  const annotation = target?.typeAnnotation?.typeAnnotation;

  return annotation?.type === 'TSTypeReference' && annotation.typeName?.type === 'Identifier'
    ? annotation.typeName.name
    : undefined;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const typeOnly = new Set<string>();

    function checkClass(node: any) {
      if (!node.decorators?.length) return;

      const constructor = node.body.body.find(
        (member: any) => member.type === 'MethodDefinition' && member.kind === 'constructor'
      );

      for (const parameter of constructor?.value.params ?? []) {
        const name = annotatedName(parameter);

        if (
          name !== undefined &&
          typeOnly.has(name) &&
          !injectedExplicitly(parameter) &&
          !injectedExplicitly(parameter.parameter ?? {})
        )
          context.report({ node: parameter, message });
      }
    }

    return {
      ImportDeclaration(node: any) {
        for (const specifier of node.specifiers ?? [])
          if (node.importKind === 'type' || specifier.importKind === 'type')
            typeOnly.add(specifier.local.name);
      },
      ClassDeclaration: checkClass,
      ClassExpression: checkClass
    };
  }
});
