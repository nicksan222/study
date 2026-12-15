/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Entity and DTO validation rules live in a parallel *.validation.ts class.          │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Inline `.refine((value) => ...)`, `.superRefine(...)` and `.check(...)` callbacks and    │
 * │ local predicates in `entities/*.entity.ts` and `dto/*.dto.ts`. Every rule a contract     │
 * │ enforces is a named static method of one class in the sibling validation file, so a      │
 * │ reader finds all of an entity's checks in one place and each check has a name.           │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // projects/entities/project.validation.ts                                             │
 * │   export class ProjectValidation {                                                       │
 * │     // One to three visible letter or number graphemes.                                  │
 * │     static monogram(value: string): boolean { ... }                                      │
 * │     static atMost(limit: number) { return (items: unknown[]) => items.length <= limit; } │
 * │   }                                                                                      │
 * │   // projects/entities/project.entity.ts                                                 │
 * │   monogram: z.string().refine(ProjectValidation.monogram)                                │
 * │   tags: z.array(tag).refine(ProjectValidation.atMost(8))                                 │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   monogram: z.string().refine((value) => value.length <= 3)                              │
 * │   function validMonogram(value: string) { ... }  // then .refine(validMonogram)          │
 * │   export function monogram(value: string) { ... } // in project.validation.ts            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { kebab, pascalCase, pathBelow } from '../application-layout.ts';

const contractFile = new RegExp(`(?:^|/)(entities|dto)/(${kebab})\\.(entity|dto)\\.ts$`);

const validationFile = new RegExp(`(?:^|/)(?:entities|dto)/(${kebab})\\.validation\\.ts$`);

const refinements = new Set(['refine', 'superRefine', 'check']);

const inlineRule = (base: string) =>
  `Name this rule as a static method of ${pascalCase(base)}Validation in ./${base}.validation.ts ` +
  'and pass it to the refinement, so every check of the contract lives in one class.';

const validationShape = (owner: string) =>
  `A validation file exports one class, ${owner}, whose rules are static methods; ` +
  'keep helpers as private static methods and shared values as module constants.';

const unboundThis = (owner: string) =>
  `Refinements receive ${owner} methods unbound; refer to ${owner}, not this.`;

/** The local names bound to the sibling validation module. */
function validationBindings(statements: readonly any[], base: string): Set<string> {
  const names = new Set<string>();
  const sibling = new RegExp(`^\\./${base}\\.validation(?:\\.ts)?$`);

  for (const statement of statements)
    if (statement.type === 'ImportDeclaration' && sibling.test(statement.source.value))
      for (const specifier of statement.specifiers) names.add(specifier.local.name);

  return names;
}

/** `Owner.rule` or `Owner.rule(argument)` where Owner comes from the sibling validation file. */
function namedRule(argument: any, bindings: Set<string>): boolean {
  const member = argument?.type === 'CallExpression' ? argument.callee : argument;

  return (
    member?.type === 'MemberExpression' &&
    !member.computed &&
    member.object.type === 'Identifier' &&
    bindings.has(member.object.name)
  );
}

function checkContract(context: any, base: string, program: any) {
  const bindings = validationBindings(program.body, base);

  return {
    CallExpression(node: any) {
      const callee = node.callee;

      if (
        callee.type !== 'MemberExpression' ||
        callee.computed ||
        !refinements.has(callee.property.name)
      )
        return;

      if (!namedRule(node.arguments[0], bindings))
        context.report({ node: node.arguments[0] ?? node, message: inlineRule(base) });
    }
  };
}

const functionInit = new Set(['ArrowFunctionExpression', 'FunctionExpression']);

function moduleValue(declaration: any): boolean {
  return (
    declaration?.type === 'VariableDeclaration' &&
    declaration.declarations.every((declarator: any) => !functionInit.has(declarator.init?.type))
  );
}

const typeDeclarations = new Set(['TSTypeAliasDeclaration', 'TSInterfaceDeclaration']);

function allowedStatement(statement: any, owner: string): boolean {
  if (statement.type === 'ImportDeclaration') return true;

  if (typeDeclarations.has(statement.type)) return true;

  if (statement.type === 'ExportNamedDeclaration') {
    const declaration = statement.declaration;

    if (statement.exportKind === 'type' || typeDeclarations.has(declaration?.type)) return true;

    return declaration?.type === 'ClassDeclaration' && declaration.id?.name === owner;
  }

  return moduleValue(statement);
}

function checkClass(context: any, owner: string, declaration: any) {
  for (const member of declaration.body.body) {
    const privateConstructor =
      member.type === 'MethodDefinition' &&
      member.kind === 'constructor' &&
      member.accessibility === 'private';

    if (!member.static && !privateConstructor)
      context.report({ node: member, message: validationShape(owner) });
  }
}

function checkValidation(context: any, base: string) {
  const owner = `${pascalCase(base)}Validation`;
  let classes = 0;

  return {
    Program(program: any) {
      for (const statement of program.body) {
        if (!allowedStatement(statement, owner)) {
          context.report({ node: statement, message: validationShape(owner) });
          continue;
        }

        if (statement.declaration?.type === 'ClassDeclaration') {
          classes += 1;
          checkClass(context, owner, statement.declaration);
        }
      }

      if (classes !== 1) context.report({ node: program, message: validationShape(owner) });
    },
    ThisExpression(node: any) {
      context.report({ node, message: unboundThis(owner) });
    }
  };
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null) return {};

    const validation = validationFile.exec(path);

    if (validation) return checkValidation(context, validation[1]!);

    const contract = contractFile.exec(path);

    if (!contract) return {};

    const base = contract[2]!;
    let handlers: Record<string, (node: any) => void> = {};

    return {
      Program(program: any) {
        handlers = checkContract(context, base, program);
      },
      CallExpression(node: any) {
        handlers.CallExpression?.(node);
      }
    };
  }
});
