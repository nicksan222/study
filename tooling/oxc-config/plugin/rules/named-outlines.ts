/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep SVG path data in the one file that writes it for shorts.                      │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents shapes nobody can picture from their source. Scenes and drawing techniques put  │
 * │ outlines together from named points instead.                                             │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   outlineFrom(stem).curve({ towards: belly, to: tip }).closed()                          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   'M0 0Q-60 -60 -150 -20Z'                                                               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { testFile } from '../test-owners.ts';

const SHORTS = '/packages/server/src/shorts/';

const WRITER = `${SHORTS}drawing/support/outline.ts`;

/** A command letter followed by at least two numbers, as in `L10 20` or `Q-4,8 ...`. */
const pathData = /^\s*[MLCSQTA]\s*-?[\d.]+[\s,]*-?[\d.]+/iu;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (!filename.includes(SHORTS) || filename.endsWith(WRITER) || testFile(filename)) return {};

    const check = (node: any, text: string) => {
      if (pathData.test(text))
        context.report({
          node,
          message:
            'Build this shape from named points with the helpers in drawing/support/outline.ts.'
        });
    };

    return {
      Literal(node: any) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateLiteral(node: any) {
        check(node, node.quasis.map((part: any) => part.value.raw).join('0'));
      }
    };
  }
});
