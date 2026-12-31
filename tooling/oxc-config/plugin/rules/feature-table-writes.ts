/** Allow feature repositories to read shared tables and write the tables their feature owns. */
import { defineRule } from 'vite-plus/lint/plugins';

import { featureOf, pathBelow } from '../application-layout.ts';
import { importedValue } from '../architecture-imports.ts';
import { memberName } from '../lexical-bindings.ts';
import { chain } from './persistence-syntax.ts';

const memberships: Readonly<Record<string, readonly string[]>> = {
  project_notes: ['projects', 'notes'],
  project_materials: ['projects', 'materials'],
  preferences: ['settings', 'auth'],
  content_snapshots: ['pages', 'sources'],
  blocks: ['pages', 'sources'],
  chunks: ['pages', 'sources']
};

// Link rows belong to the feature that manages the linked item. Attempt and
// practice tables belong to Learning, while authored versions belong to Materials.
const domains: readonly [RegExp, string][] = [
  [/^(?:project_sources|note_sources|sources|source_.+)$/, 'sources'],
  [/^(?:project_pages|note_pages|pages|page_.+)$/, 'pages'],
  [
    /^(?:material_(?:quiz_(?:attempt|response|selection)|card_(?:schedule|review))|learning_)/,
    'learning'
  ],
  [/^(?:note_materials|materials|material_.+)$/, 'materials'],
  [/^(?:notes|messages|citations|note_.+|message_.+|assistant_.+)$/, 'notes'],
  [/^projects$/, 'projects'],
  [/^integration_/, 'integrations'],
  [/^(?:recordings|recording_.+)$/, 'recordings'],
  [/^shorts?(?:_.+)?$/, 'shorts'],
  [/^themes$/, 'settings'],
  [/^(?:reactive_|codes_|ai_usage$|document_assets$)/, 'core']
];

function ownsTable(feature: string, table: string): boolean {
  const members = memberships[table];

  if (members) return members.includes(feature);

  const owner = domains.find(([pattern]) => pattern.test(table));

  return !owner || owner[1] === feature;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');
    const feature = path && featureOf(path);

    if (!feature || !path?.endsWith('.repository.ts')) return {};

    return {
      CallExpression(node) {
        const method = memberName(node.callee);

        if (!['insert', 'update', 'delete'].includes(method ?? '')) return;

        const table = importedValue(context, node.arguments[0]);

        if (!table?.target?.startsWith('core/database/') || ownsTable(feature, table.name)) return;

        if (chain(context, node))
          context.report({ node, message: `The ${feature} feature cannot write ${table.name}.` });
      }
    };
  }
});
