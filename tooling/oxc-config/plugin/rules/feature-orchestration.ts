/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep native fetch and Promise construction out of server feature orchestration.    │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ In production feature service/store/workflow/agent/tool owners and sources/fetch.ts,     │
 * │ prevents native fetch and new Promise. Async functions that await platform dependencies  │
 * │ are allowed. I/O adapter modules are outside this path check.                            │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/features/sources/service.ts                                         │
 * │   async function load(sources) { return await sources.read(); }                          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/features/sources/service.ts                                         │
 * │   async function load() { return fetch(url); }                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { effectBindings, serverProduction } from '../effect-bindings.ts';
import { nativeGlobal } from './native-global.ts';

const message =
  'Await platform dependencies in feature orchestration; Promise construction and fetch belong at I/O boundaries.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');

    if (
      !serverProduction(path) ||
      !/\/apps\/server\/src\/features\/.*\/(?:[^/]+[.])?(?:service|store|workflow|agent|tool)\.ts$|\/apps\/server\/src\/features\/.*\/(?:service|store|workflow|agents?|tools?)\/[^/]+\.ts$|\/apps\/server\/src\/features\/sources\/fetch\.ts$/.test(
        path
      )
    )
      return {};

    const bindings = effectBindings(context);

    return {
      CallExpression(node) {
        if (nativeGlobal(bindings, node.callee) === 'fetch') context.report({ node, message });
      },
      NewExpression(node) {
        if (nativeGlobal(bindings, node.callee) === 'Promise') context.report({ node, message });
      }
    };
  }
});
