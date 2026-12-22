import { Node } from '@tiptap/core';
import type { JSONContent, MarkdownToken } from '@tiptap/core';
import { TaskItem } from '@tiptap/extension-list/task-item';
import { TaskList } from '@tiptap/extension-list/task-list';

/** Marked reads an item with no text after its box as ordinary text. */
const emptyTask = /^\[([ xX])\]\s*$/;

function taskState(item: MarkdownToken) {
  if (item.task) return Boolean(item.checked);

  const empty = emptyTask.exec((item.text ?? '').trimEnd());

  return empty ? empty[1] !== ' ' : undefined;
}

/** The box is state on the item, so its token is not part of the item's text. */
function taskTokens(item: MarkdownToken): MarkdownToken[] {
  if (!item.task) return [];

  const [first, ...rest] = (item.tokens ?? []).filter((token) => token.type !== 'checkbox');

  if (!first?.tokens) return first ? [first, ...rest] : [];

  return [{ ...first, tokens: first.tokens.filter((token) => token.type !== 'checkbox') }, ...rest];
}

/** Splits a list where plain items and tasks meet: a document list holds only one kind. */
function taskRuns(items: MarkdownToken[]) {
  const runs: { task: boolean; items: MarkdownToken[] }[] = [];

  for (const item of items) {
    const task = taskState(item) !== undefined;
    const run = runs.at(-1);

    if (run?.task === task) run.items.push(item);
    else runs.push({ task, items: [item] });
  }

  return runs;
}

/**
 * Reads tasks from the lists Marked already recognizes. The extension's own tokenizer would be
 * registered on the Marked instance shared with editors that have no checklist.
 */
const noteTaskList = Node.create({
  ...TaskList.config,
  priority: 110,
  markdownTokenName: 'list',
  markdownTokenizer: undefined,
  parseMarkdown: (token, helpers) => {
    const runs = token.ordered ? [] : taskRuns(token.items ?? []);

    if (!runs.some((run) => run.task)) return [];

    return runs.flatMap((run): JSONContent[] => {
      if (!run.task) return helpers.parseChildren([{ ...token, items: run.items }]);

      const content = run.items.flatMap((item) =>
        helpers
          .parseChildren([{ ...item, type: 'list_item', task: false, tokens: taskTokens(item) }])
          .map((node) => ({
            type: 'taskItem',
            attrs: { checked: taskState(item) },
            content: node.content?.length ? node.content : [{ type: 'paragraph' }]
          }))
      );

      return [{ type: 'taskList', content }];
    });
  }
});

export function noteChecklist(checkboxLabel?: string) {
  return [
    noteTaskList,
    TaskItem.configure({
      nested: true,
      a11y: checkboxLabel
        ? {
            checkboxLabel: (node) =>
              [checkboxLabel, node.firstChild?.textContent].filter(Boolean).join(': ')
          }
        : undefined
    })
  ];
}
