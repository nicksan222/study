import { defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

import { memberName } from '../lexical-bindings.ts';
import { api, chain, sqlTokens, statementKind, templateText } from './persistence-syntax.ts';
import { production } from './synchronous-transactions.ts';

const terminals = new Set(['all', 'execute', 'get', 'run']);

const dataStatements = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'REPLACE']);

const maxLines = 34;

const maxTokens = 150;

function continues(node: ESTree.CallExpression): boolean {
  const member = node.parent;
  const next = member?.parent;

  return (
    member?.type === 'MemberExpression' &&
    member.object === node &&
    next?.type === 'CallExpression' &&
    next.callee === member
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    function checkBudget(
      node: ESTree.CallExpression | ESTree.TaggedTemplateExpression,
      tokens: number
    ) {
      const lines = node.loc.end.line - node.loc.start.line + 1;

      if (lines > maxLines || tokens > maxTokens)
        context.report({
          node,
          message: `Keep Drizzle queries within ${maxLines} lines and ${maxTokens} tokens (${lines} lines, ${tokens} tokens). Name complex projections, predicates, or subqueries.`
        });
    }

    return {
      CallExpression(node) {
        const method = memberName(node.callee);

        if (!method || (!terminals.has(method) && continues(node))) return;

        const query = chain(context, node);

        if (!query || query.methods.slice(0, -1).some(({ name }) => terminals.has(name))) return;

        checkBudget(node, context.sourceCode.getTokens(node).length);
      },
      TaggedTemplateExpression(node) {
        if (!api(context, node.tag, 'sql')) return;

        const tokens = sqlTokens(templateText(node.quasi) ?? '');

        if (dataStatements.has(statementKind(tokens) ?? '')) checkBudget(node, tokens.length);
      }
    };
  }
});
