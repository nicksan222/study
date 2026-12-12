import { defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

import { featureOf, pathBelow, publicServerApi } from '../application-layout.ts';
import { importedValue } from '../architecture-imports.ts';
import { binding, imported, memberName } from '../lexical-bindings.ts';

const nest = /^@nestjs\/common$/;

const nativeError =
  /^(?:Error|AggregateError|EvalError|RangeError|ReferenceError|SyntaxError|TypeError|URIError)$/;

const factoryExports = 'Export error factories as named synchronous functions from errors.ts.';

const noSubclasses = 'Use a built-in exception or StudyError in a named error factory.';

function isException(name: string | undefined): boolean {
  return name !== undefined && /^[A-Z]\w*Exception$/.test(name);
}

function nestExceptionImport(definition: any): boolean {
  const specifier = definition.node;

  return (
    specifier.parent?.source?.value === '@nestjs/common' &&
    isException(specifier.imported?.name ?? specifier.imported?.value)
  );
}

function studyErrorConstructor(context: any, expression: ESTree.Node): boolean {
  const resolved = importedValue(context, expression);

  return (
    resolved?.name === 'StudyError' &&
    (resolved.source === '@study/server/api' || resolved.target === 'api/errors')
  );
}

function isErrorConstructor(context: any, expression: ESTree.Node): boolean {
  if (studyErrorConstructor(context, expression)) return true;

  if (expression.type === 'MemberExpression')
    return isException(memberName(expression)) && imported(context, expression.object, nest);

  if (expression.type !== 'Identifier') return false;

  const definitions = binding(context, expression)?.defs;

  return (
    (nativeError.test(expression.name) && !definitions?.length) ||
    (definitions?.some(nestExceptionImport) ?? false)
  );
}

function emptyErrorsModule(statements: readonly ESTree.Node[]): boolean {
  const [statement] = statements;

  return (
    statements.length === 1 &&
    statement?.type === 'ExportNamedDeclaration' &&
    !statement.declaration &&
    !statement.source &&
    statement.specifiers.length === 0
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null || publicServerApi(path) || path.endsWith('.spec.ts')) return {};

    const feature = featureOf(path);

    if (!feature) return {};

    const file = `${feature}/errors.ts`;
    const ownsFactories = path === file;

    function checkConstruction(node: ESTree.NewExpression | ESTree.CallExpression) {
      if (!ownsFactories && isErrorConstructor(context, node.callee))
        context.report({
          node,
          message: `Construct feature errors in ${file} and call a named factory.`
        });
    }

    function checkClass(node: ESTree.Node & { superClass?: ESTree.Node | null }) {
      if (node.superClass && isErrorConstructor(context, node.superClass))
        context.report({ node, message: noSubclasses });
    }

    return {
      Program(node) {
        if (!ownsFactories) return;

        // The resource schematic reserves the file before a feature has an error to declare.
        if (emptyErrorsModule(node.body)) return;

        const declarations = node.body.filter(
          (statement) => statement.type !== 'ImportDeclaration'
        );

        if (declarations.length === 0) context.report({ node, message: factoryExports });

        for (const statement of declarations) {
          if (
            statement.type !== 'ExportNamedDeclaration' ||
            statement.declaration?.type !== 'FunctionDeclaration' ||
            statement.declaration.async ||
            statement.declaration.generator
          )
            context.report({ node: statement, message: factoryExports });
        }
      },
      NewExpression: checkConstruction,
      CallExpression: checkConstruction,
      ClassDeclaration: checkClass,
      ClassExpression: checkClass
    };
  }
});
