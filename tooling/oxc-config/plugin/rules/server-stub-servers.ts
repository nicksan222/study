/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep every server test's stand-in HTTP service in its own declarative stub file.   │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ `Bun.serve` in server specs and stubs, `defineStub` outside `*.stub.ts`, stub files      │
 * │ that export anything besides one exported definition, and production imports of stubs.   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/test/testing/web-site.stub.ts                                       │
 * │   export const webSite = defineStub({ routes: { ... } });                                │
 * │   // packages/server/src/sources/processing/workflows/source-ingestion.workflow.spec.ts  │
 * │   await using site = webSite.start().once('page', { body: html });                       │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/sources/sources.service.spec.ts                                 │
 * │   await using site = Bun.serve({ port: 0, fetch: () => new Response('page') });          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow } from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';
import { imported } from '../lexical-bindings.ts';
import { resolveValue } from '../module-values.ts';
import { bunOperation } from '../process-operations.ts';

/** The harness and its own suite define stubs inline to exercise the harness itself. */
const harness = /^test\/testing\/support\/stub-server(?:\.spec)?\.ts$/;

const harnessSource = (source: string) =>
  /^@study\/server\/testing\/support$|(?:^|\/)stub-server(?:\.ts)?$/.test(source);

const stubSource = /\.stub(?:\.ts)?$/;

export default defineRule({
  meta: {
    type: 'problem',
    messages: {
      serve: 'Declare stub servers with defineStub in their own *.stub.ts file.',
      placement: 'Call defineStub only in a *.stub.ts file.',
      shape: 'A *.stub.ts file exports exactly one defineStub definition and nothing else.',
      production: 'Only tests import *.stub.ts files.'
    }
  },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/');

    if (path === null || harness.test(path)) return {};

    const stub = path.endsWith('.stub.ts');
    const suite = /\.(?:spec|test)\.ts$/.test(path);
    // Test infrastructure such as the control server may import stubs but serves real APIs.
    const test = suite || path.startsWith('test/');
    const definitions: any[] = [];
    let exports = 0;

    const edges = moduleEdges(context, (node, source) => {
      if (source !== null && !test && !stub && stubSource.test(source))
        context.report({ node, messageId: 'production' });
    });

    return {
      ...edges,
      ExportNamedDeclaration(node: any) {
        edges.ExportNamedDeclaration(node);
        exports += node.declaration?.declarations?.length ?? (node.declaration ? 1 : 0);
        exports += node.specifiers.length;
      },
      ExportDefaultDeclaration() {
        exports++;
      },
      ExportAllDeclaration(node: any) {
        edges.ExportAllDeclaration(node);
        exports++;
      },
      CallExpression(node: any) {
        edges.CallExpression(node);

        if ((stub || suite) && bunOperation(context, node.callee) === 'serve')
          context.report({ node, messageId: 'serve' });

        if (!imported(context, resolveValue(context, node.callee), harnessSource, 'defineStub'))
          return;

        if (stub) definitions.push(node);
        else context.report({ node, messageId: 'placement' });
      },
      'Program:exit'(node: any) {
        if (stub && (definitions.length !== 1 || exports !== 1 || !exportedConst(definitions[0])))
          context.report({ node, messageId: 'shape' });
      }
    };
  }
});

/** Whether a defineStub call initializes a top-level exported const. */
function exportedConst(call: any): boolean {
  const declarator = call.parent;

  if (declarator?.type !== 'VariableDeclarator') return false;

  const declaration = declarator.parent.parent;

  return declaration?.type === 'ExportNamedDeclaration' && declaration.parent?.type === 'Program';
}
