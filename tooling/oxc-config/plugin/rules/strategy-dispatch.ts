/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep what differs between kinds of shorts in the entry of each kind.               │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents branches on the name of a scene, sequence, style, drawing technique or feed     │
 * │ slide, which a new one would have to be added to. Each kind answers for itself instead.  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   sequences[sequence].needsPictures                                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   sequence === 'picture_tour'                                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

const testFile = /\.(?:spec|test)\.tsx?$/u;

/** Where kinds are looked up, what holds the name of one there, and what has a shape per kind. */
const owners = [
  {
    path: /\/packages\/server\/src\/shorts\//u,
    names: new Set(['scene', 'sequence', 'style', 'technique']),
    shaped: new Set(['scene'])
  },
  {
    path: /\/packages\/client\/src\/features\/shorts\//u,
    names: new Set(['kind', 'sequence', 'style']),
    shaped: new Set(['slide', 'shown'])
  }
];

const equality = new Set(['===', '!==', '==', '!=']);

function nameOf(node: any): string | undefined {
  if (node.type === 'Identifier') return node.name;

  if (node.type === 'ChainExpression') return nameOf(node.expression);

  return node.type === 'MemberExpression' && !node.computed ? node.property.name : undefined;
}

const isText = (node: any) => node.type === 'Literal' && typeof node.value === 'string';

type Owner = (typeof owners)[number];

function branches({ left, operator, right }: any, { names, shaped }: Owner): boolean {
  const holdsKind = (node: any) => names.has(nameOf(node) ?? '');

  if (equality.has(operator))
    return (isText(left) && holdsKind(right)) || (isText(right) && holdsKind(left));

  if (operator === 'in') return isText(left) && shaped.has(nameOf(right) ?? '');

  return operator === 'instanceof' && nameOf(right)?.endsWith('Technique') === true;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const owner = owners.find(({ path }) => path.test(filename));

    if (!owner || testFile.test(filename)) return {};

    const report = (node: any) =>
      context.report({
        node,
        message:
          'Give each kind its own answer in its registry entry or strategy, and read it from there.'
      });

    return {
      BinaryExpression(node) {
        if (branches(node, owner)) report(node);
      },
      SwitchStatement(node) {
        if (owner.names.has(nameOf(node.discriminant) ?? '')) report(node);
      }
    };
  }
});
