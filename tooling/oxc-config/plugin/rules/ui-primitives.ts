/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keeps UI behavior and styles in UI SDK primitive and style files, one folder each. │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ UI SDK imports outside `.primitive.ts` and `.style.ts` files in packages/ui, and those   │
 * │ files outside a component folder or packages/ui/src/primitives. In packages/ui it also   │
 * │ rejects components without a folder, files not named after their folder, literal class   │
 * │ names in component markup, and Base UI. Files in ui-component-policy.ts are exempt from  │
 * │ the last four until they are migrated; tests may import UI SDK.                          │
 * │ A `.primitive.ts` file must import UI SDK and must not import React, so behavior is a    │
 * │ UI SDK definition or context behavior instead of a hook or a factory of React props.     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   components/select-control/select-control.tsx                                           │
 * │   components/select-control/select-control.primitive.ts                                  │
 * │   components/select-control/select-control.style.ts                                      │
 * │   primitives/return-focus.primitive.ts                                                   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   components/select-control.tsx                                                          │
 * │   import { Select } from '@ui-sdk/react/select'; // in select-control.tsx                │
 * │   <span className="study-select-icon" />                                                 │
 * │   import { useState } from 'react'; // in select-control.primitive.ts                    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';
import { unmigratedUiComponents } from '../ui-component-policy.ts';

const uiSdk = /^@ui-sdk\//;

const baseUi = /^@base-ui\//;

const react = /^react(?:-dom)?(?:\/|$)/;

const testFile = /\.(?:test|spec)\.tsx?$/;

const definitionFile = /\.(?:primitive|style)\.ts$/;

/** Explains why a file does not belong where it is, or returns null when it does. */
function placementProblem(path: string): string | null {
  const [, directory, rest] =
    /\/packages\/ui\/src\/(components|primitives)\/(.+)$/.exec(path) ?? [];

  if (!directory || !rest)
    return /\.(?:primitive|style)\.tsx?$/.test(path)
      ? 'Keep primitive and style files beside their component or in packages/ui/src/primitives.'
      : null;

  if (directory === 'primitives')
    return !rest.includes('/') && (definitionFile.test(rest) || testFile.test(rest))
      ? null
      : 'Name shared behavior `<name>.primitive.ts` and shared styles `<name>.style.ts`.';

  const segments = rest.split('/');
  const [folder = '', file = ''] = segments;

  if (segments.length === 1)
    return unmigratedUiComponents.has(folder.replace(/(?:\.test)?\.tsx?$/, ''))
      ? null
      : 'Give each component its own folder: components/<name>/<name>.tsx.';

  return segments.length === 2 && (file.startsWith(`${folder}.`) || file.startsWith(`${folder}-`))
    ? null
    : 'Name each file after its component folder, without nested folders.';
}

/** Finds a class name written in markup, including inside conditions and helper calls. */
function hasLiteralText(node: ESTree.Node | null | undefined): boolean {
  switch (node?.type) {
    case 'Literal':
      return typeof node.value === 'string';
    case 'TemplateLiteral':
      return true;
    case 'JSXExpressionContainer':
      return hasLiteralText(node.expression);
    case 'ConditionalExpression':
      return hasLiteralText(node.consequent) || hasLiteralText(node.alternate);
    case 'LogicalExpression':
      return hasLiteralText(node.left) || hasLiteralText(node.right);
    case 'CallExpression':
      return node.arguments.some(hasLiteralText);
    default:
      return false;
  }
}

/** UI SDK owns component behavior and styles, defined beside the component or shared. */
export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');
    const test = testFile.test(path);
    const definition = path.includes('/packages/ui/src/') && definitionFile.test(path);
    const migrated =
      /\/packages\/ui\/src\/(?:components\/[^/]+\/|primitives\/)/.test(path) && !test;

    const primitive = definition && path.endsWith('.primitive.ts');
    let usesUiSdk = false;

    return {
      ...moduleEdges(context, (node, source) => {
        if (!source) return;

        usesUiSdk ||= uiSdk.test(source);

        if (primitive && react.test(source))
          context.report({
            node,
            message:
              'Define behavior with UI SDK (`definePrimitive` or `create<Thing>(context, options)`), not React.'
          });

        if (uiSdk.test(source) && !definition && !test)
          context.report({
            node,
            message:
              'Import UI SDK in a `.primitive.ts` or `.style.ts` file of packages/ui and use it from there.'
          });

        if (baseUi.test(source) && migrated)
          context.report({ node, message: 'Build migrated components on UI SDK, not Base UI.' });
      }),
      Program(node) {
        const message = placementProblem(path);

        if (message) context.report({ node, message });
      },
      'Program:exit'(node) {
        if (primitive && !usesUiSdk)
          context.report({ node, message: 'Build `.primitive.ts` files on UI SDK.' });
      },
      JSXAttribute(node) {
        if (migrated && node.name.name === 'className' && hasLiteralText(node.value))
          context.report({
            node,
            message: "Define class names in the component's `.style.ts` file."
          });
      }
    };
  }
});
