import { InputRule, Node } from '@tiptap/core';
import type { JSONContent, MarkdownToken } from '@tiptap/core';
import { TaskItem } from '@tiptap/extension-list/task-item';
import { TaskList } from '@tiptap/extension-list/task-list';
import { TextSelection } from '@tiptap/pm/state';

/** Marked reads an item with no text after its box as ordinary text. */
const emptyTask = /^\[([ xX])\]\s*$/;

function taskState(item: MarkdownToken) {
  if (item.task) return Boolean(item.checked);

  const empty = emptyTask.exec((item.text ?? '').trimEnd());

  return empty ? empty[1] !== ' ' : undefined;
}

/**
 * Turns `- [ ] ` into a task as it is typed. The dash has already made a list item by the time the
 * box is complete, and the extension's own rule only wraps text outside a list.
 */
const typedTask = new InputRule({
  find: /^\[([ xX]?)\]\s$/,
  handler: ({ state, range, match }) => {
    const { tr, schema } = state;
    const $box = state.doc.resolve(range.from);
    const depth = $box.depth - 1;
    const list = depth > 1 ? $box.node(depth - 1) : undefined;
    const { taskList, taskItem } = schema.nodes;

    if (list?.type.name !== 'bulletList' || $box.index(depth) !== 0 || !taskList || !taskItem)
      return null;

    const item = tr.delete(range.from, range.to).doc.resolve(range.from).node(depth);
    const items = tr.doc.resolve(range.from).node(depth - 1);
    const index = $box.index(depth - 1);
    const before = items.content.cut(0, $box.before(depth) - $box.start(depth - 1));
    const after = items.content.cut(before.size + item.nodeSize);
    const task = taskItem.create({ checked: /x/i.test(match[1] ?? '') }, item.content);
    const pieces = [
      ...(index > 0 ? [list.copy(before)] : []),
      taskList.create(null, task),
      ...(after.size > 0 ? [list.copy(after)] : [])
    ];
    const start = $box.before(depth - 1);

    tr.replaceWith(start, start + items.nodeSize, pieces);
    // The task list, its item and its paragraph each open one position before the text.
    tr.setSelection(TextSelection.create(tr.doc, start + (index > 0 ? before.size + 2 : 0) + 3));

    return undefined;
  }
});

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
  addInputRules: () => [typedTask],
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
