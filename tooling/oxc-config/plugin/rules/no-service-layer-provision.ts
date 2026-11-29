/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep feature layer composition at service boundaries.                              │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Service operations from composing feature layers at execution time.                      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │ Inventory.use((inventory) => inventory.stock());                                         │
 * │ workerLayer.pipe(Layer.provide(Inventory.layer));                                        │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │ Inventory.use((inventory) => inventory.stock()).pipe(Effect.provide(Inventory.layer));   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { importedValue, serverPath } from '../architecture-imports.ts';
import { effectBindings, serverProduction } from '../effect-bindings.ts';
import { enterNode, memberName } from '../lexical-bindings.ts';
import { factoryCall, resolveValue } from './module-factories.ts';

const compositions = new Set([
  'Layer.merge',
  'Layer.mergeAll',
  'Layer.provide',
  'Layer.provideMerge',
  'Function.pipe',
  'pipe'
]);

function serviceName(feature: string) {
  return feature.replace(/(^|-)([a-z])/g, (_, _separator, letter) => letter.toUpperCase());
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!serverProduction(context.filename)) return {};

    const owner = /^features\/([^/]+)\/service\//.exec(serverPath(context.filename) ?? '')?.[1];

    if (!owner) return {};

    const effects = effectBindings(context);
    const ownService = serviceName(owner);

    function importedLayer(argument: any) {
      const layer = importedValue(context, argument);
      const feature = /^features\/([^/]+)(?:\/(?:service\/)?index)?$/.exec(
        layer?.target ?? ''
      )?.[1];

      if (!layer || !feature) return;

      const service = serviceName(feature);

      if (layer.name === `${service}.layer` || layer.name === `${service}Service.layer`)
        return { name: layer.name, service };
    }

    function localLayer(member: any) {
      if (memberName(member) !== 'layer') return;

      const service = factoryCall(context, member.object, 'service');

      if (service?.arguments[0]?.value === `study/${ownService}`)
        return { name: `${ownService}.layer`, service: ownService };
    }

    function composedLayers(value: any): any[] {
      if (value.type === 'ArrayExpression') return value.elements;

      if (value.type === 'SpreadElement') return [value.argument];

      if (value.type !== 'CallExpression') return [];

      if (compositions.has(effects.resolve(value.callee) ?? '')) return value.arguments;

      if (memberName(value.callee) === 'pipe') return [value.callee.object, ...value.arguments];

      return [];
    }

    function checkLayers(argument: any, node = argument, seen = new Set<any>()) {
      const value = resolveValue(context, argument);
      const layer = importedLayer(argument) ?? localLayer(value);

      if (layer) {
        context.report({
          node,
          message: `Compose ${layer.name} at the application boundary and consume ${layer.service} in this operation.`
        });

        return;
      }

      if (!enterNode(value, seen)) return;

      for (const child of composedLayers(value)) checkLayers(child, node, seen);
    }

    return {
      ImportDeclaration: effects.imports,
      CallExpression(node) {
        if (effects.resolve(node.callee) !== 'Effect.provide') return;

        for (const argument of node.arguments.slice(0, 2)) checkLayers(argument);
      }
    };
  }
});
