/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Isolates harness contract-test artifacts from the journey artifact owner.          │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ packages/client/test/e2e/harness/*.test.ts fixtures allocating literal test-results/ paths;  │
 * │ temporaryArtifacts owns their directories. Direct Bun.Glob diagnostic reads are exempt.  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   const directory = await temporaryArtifacts();                                          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   const directory = 'test-results/focus';                                                │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { memberName } from '../lexical-bindings.ts';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (!/\/packages\/client\/test\/e2e\/harness\/.*\.test\.ts$/.test(filename)) return {};

    const reportPath = (node: any, value: unknown) => {
      if (typeof value !== 'string' || !value.startsWith('test-results/')) return;

      // Reading worker diagnostics does not allocate an artifact directory.
      if (node.parent?.type === 'NewExpression' && memberName(node.parent.callee) === 'Glob')
        return;

      context.report({
        node,
        message:
          'Use temporaryArtifacts() for contract fixtures; test-results belongs to the bounded journey artifact owner.'
      });
    };

    return {
      Literal(node) {
        reportPath(node, node.value);
      },
      TemplateLiteral(node) {
        reportPath(node, node.quasis[0]?.value.cooked);
      }
    };
  }
});
