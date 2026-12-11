/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keeps client navigation and search state on TanStack's typed router.               │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Non-test client code manipulating browser history/location, parsing URLSearchParams or   │
 * │ using internal anchor hrefs. Internal path literals must be lowercase kebab-case without │
 * │ trailing slashes; bound index file-route IDs may retain their slash. app/router.ts owns  │
 * │ URL adaptation, lib/host.ts may read origin/protocol, and external anchors remain legal. │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { Link } from '@tanstack/react-router';                                         │
 * │   const view = <Link to="/library" search={{ project: search.project }} />;              │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   const view = <a href="/library">{t('Library')}</a>;                                    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';
import { declarations } from '../syntax.ts';
import type { Declarations } from '../syntax.ts';
import { webFile } from '../web-files.ts';
import { nativeGlobal } from './native-global.ts';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const current = webFile(context.filename);

    if (!current || current === 'routeTree.gen.ts') return {};

    const routerAdapter = current === 'app/router.ts';

    const bindings = declarations(context);
    const report = (node: any) =>
      context.report({
        node,
        message:
          'Use TanStack Link, navigation and validated route search instead of browser URL manipulation.'
      });

    const globalPath = (node: any) => nativeGlobal(bindings, node);

    return {
      ...moduleEdges(context, (node, source, typeOnly) => {
        if (typeOnly || !['@tanstack/react-router', '@tanstack/history'].includes(source ?? ''))
          return;

        if (
          node.specifiers?.some(
            (item: any) =>
              item.imported?.name === 'createHashHistory' ||
              item.local?.name === 'createHashHistory'
          )
        )
          context.report({
            node,
            message: 'Use browser history and standard paths instead of hash routing.'
          });
      }),
      Literal(node) {
        if (
          typeof node.value !== 'string' ||
          !node.value.startsWith('/') ||
          node.value.startsWith('//')
        )
          return;

        const literalPath = node.value.split('?')[0];
        const path = fileRouteIndexId(node, bindings, current)
          ? literalPath.slice(0, -1)
          : literalPath;

        if (
          path !== '/' &&
          !/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*|\$[a-zA-Z][a-zA-Z0-9]*|\$)(?:\/(?:[a-z0-9]+(?:-[a-z0-9]+)*|\$[a-zA-Z][a-zA-Z0-9]*|\$))*$/.test(
            path
          )
        )
          context.report({
            node,
            message:
              'Use lowercase kebab-case internal paths without hash routing or trailing slashes.'
          });
      },
      MemberExpression(node) {
        if (routerAdapter) return;

        const path = globalPath(node)?.replace(/^(?:window|globalThis)\./, '');

        if (!path) return;

        if (/^history\.(?:pushState|replaceState|back|forward|go)$/.test(path)) report(node);

        if (
          /^location\.[^.]+$/.test(path) &&
          !(current === 'lib/host.ts' && ['location.origin', 'location.protocol'].includes(path)) &&
          !(
            node.parent?.type === 'NewExpression' &&
            globalPath(node.parent.callee) === 'URLSearchParams'
          )
        )
          report(node);
      },
      AssignmentExpression(node) {
        if (routerAdapter) return;

        const path = globalPath(node.left)?.replace(/^(?:window|globalThis)\./, '');

        if (path === 'location') report(node);
      },
      NewExpression(node) {
        if (routerAdapter) return;

        if (globalPath(node.callee) === 'URLSearchParams') report(node);
      },
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'a') return;

        for (const attribute of node.attributes) {
          if (attribute.type !== 'JSXAttribute' || attribute.name.name !== 'href') continue;

          const value = hrefValue(attribute);

          if (typeof value === 'string' && /^(?:\/(?!\/)|#\/)/.test(value)) report(attribute);
        }
      }
    };
  }
});

function hrefValue(attribute: any): unknown {
  return attribute.value?.type === 'Literal'
    ? attribute.value.value
    : attribute.value?.type === 'JSXExpressionContainer' &&
        attribute.value.expression.type === 'Literal'
      ? attribute.value.expression.value
      : null;
}

/** Only a bound TanStack file route declaration can use a trailing slash as its index ID. */
function fileRouteIndexId(node: any, bindings: Declarations, current: string) {
  const call = node.parent;

  if (
    !/^routes\/(?:.*[/.])?index\.tsx?$/.test(current) ||
    node.value === '/' ||
    !node.value.endsWith('/') ||
    node.value.includes('?') ||
    call?.type !== 'CallExpression' ||
    call.arguments[0] !== node
  )
    return false;

  const callee = call.callee;

  if (callee.type !== 'Identifier') return false;

  return fileRouteImport(bindings.definition(callee));
}

/** Resolve the runtime import rather than trusting a callee spelling or shadowed alias. */
function fileRouteImport(definition: any) {
  return (
    definition?.type === 'ImportSpecifier' &&
    definition.importKind !== 'type' &&
    definition.imported?.name === 'createFileRoute' &&
    definition.parent?.source?.value === '@tanstack/react-router' &&
    definition.parent.importKind !== 'type'
  );
}
