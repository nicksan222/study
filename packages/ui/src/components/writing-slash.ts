import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/** A slash being typed: its document range, the filter after it and the highlighted choice. */
export type SlashQuery = { from: number; to: number; query: string; index: number };

type SlashChange = { close: true } | { index: number };

export const slashKey = new PluginKey<SlashQuery | null>('writing-slash');

function findSlash({ selection }: EditorState) {
  const { $from, empty } = selection;

  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;

  // Leaf nodes such as formulas count as one character, like in document positions.
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const match = /(?:^|[\s\ufffc])\/([^\s/]*)$/.exec(before);

  if (!match) return null;

  const query = match[1] ?? '';

  return { from: $from.pos - query.length - 1, to: $from.pos, query };
}

/** Only a slash the person types opens the menu: not pasted, undone, dictated or reloaded text. */
function typedSlash(transaction: Transaction, previous: EditorState, next: EditorState) {
  return (
    transaction.docChanged &&
    next.doc.content.size === previous.doc.content.size + 1 &&
    transaction.getMeta('uiEvent') === undefined &&
    transaction.getMeta('history$') === undefined &&
    transaction.getMeta('preventUpdate') === undefined
  );
}

/** Keeps the menu on the slash it opened for, starting over when the filter changes. */
function followSlash(
  found: Omit<SlashQuery, 'index'>,
  current: SlashQuery,
  transaction: Transaction,
  change?: { index: number }
) {
  const reloaded = transaction.getMeta('preventUpdate') !== undefined;

  if (reloaded || transaction.mapping.map(current.from, -1) !== found.from) return null;

  if (change) return { ...found, index: change.index };

  return { ...found, index: found.query === current.query ? current.index : 0 };
}

const hasModifier = (event: KeyboardEvent) =>
  event.isComposing || event.ctrlKey || event.metaKey || event.altKey;

/** Tracks the slash in editor state; the caller decides what the choices are and runs them. */
export function slashPlugin({
  choices,
  choose,
  attributes
}: {
  choices: (query: string) => number;
  choose: (query: SlashQuery) => void;
  attributes: (query: SlashQuery) => Record<string, string>;
}) {
  const openQuery = (state: EditorState) => {
    const slash = slashKey.getState(state);

    return slash && choices(slash.query) > 0 ? slash : null;
  };

  return new Plugin<SlashQuery | null>({
    key: slashKey,
    state: {
      init: () => null,
      apply(transaction, current, previous, next) {
        const change = transaction.getMeta(slashKey) as SlashChange | undefined;

        if (change && 'close' in change) return null;

        const found = findSlash(next);

        if (!found) return null;

        if (current) return followSlash(found, current, transaction, change);

        return found.query === '' && typedSlash(transaction, previous, next)
          ? { ...found, index: 0 }
          : null;
      }
    },
    props: {
      attributes: (state) => {
        const slash = openQuery(state);

        return slash ? attributes(slash) : {};
      },
      handleDOMEvents: {
        blur: (view) => {
          if (slashKey.getState(view.state))
            view.dispatch(view.state.tr.setMeta(slashKey, { close: true }));

          return false;
        }
      },
      handleKeyDown(view, event) {
        const slash = openQuery(view.state);

        if (!slash || hasModifier(event)) return false;

        const count = choices(slash.query);
        const update = (change: SlashChange) =>
          view.dispatch(view.state.tr.setMeta(slashKey, change));

        switch (event.key) {
          case 'ArrowDown':
            update({ index: (slash.index + 1) % count });
            break;
          case 'ArrowUp':
            update({ index: (slash.index + count - 1) % count });
            break;
          case 'Enter':
          case 'Tab':
            if (event.shiftKey) return false;

            choose(slash);
            break;
          case 'Escape':
            update({ close: true });
            event.stopPropagation();
            break;
          default:
            return false;
        }

        return true;
      }
    }
  });
}
