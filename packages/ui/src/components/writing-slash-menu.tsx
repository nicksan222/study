import { Popover } from '@base-ui/react/popover';
import type { IconComponent } from '@study/icons';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useEffect, useEffectEvent, useId, useMemo, useRef } from 'react';

import { slashKey, slashPlugin } from './writing-slash';
import type { SlashQuery } from './writing-slash';

export type SlashItem = {
  id: string;
  label: string;
  /** The Markdown that does the same while typing. */
  hint?: string;
  Icon: IconComponent;
  run: () => void;
};

export type SlashSection = { label: string; items: SlashItem[] };

const searchable = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

function matchingSections(sections: SlashSection[], query: string) {
  const wanted = searchable(query);

  return sections.flatMap(({ label, items }) => {
    const matches = items.filter((item) => searchable(item.label).includes(wanted));

    return matches.length ? [{ label, items: matches }] : [];
  });
}

/** Typing "/" lists what can be added at the caret, filtered by what follows it. */
export function WritingSlashMenu({
  editor,
  label,
  sections
}: {
  editor: Editor;
  label: string;
  sections: SlashSection[];
}) {
  const id = useId();
  const slash = useEditorState({
    editor,
    selector: ({ editor: current }) => slashKey.getState(current.state) ?? null
  });
  const itemId = (item: SlashItem) => `${id}-${item.id}`;
  const matching = (query: string) =>
    matchingSections(sections, query).flatMap((section) => section.items);
  const run = (query: SlashQuery, item: SlashItem | undefined) => {
    if (!item) return;

    editor.chain().focus().deleteRange({ from: query.from, to: query.to }).run();
    item.run();
  };
  const choices = useEffectEvent((query: string) => matching(query).length);
  const choose = useEffectEvent((query: SlashQuery) =>
    run(query, matching(query.query)[query.index])
  );
  const attributes = useEffectEvent((query: SlashQuery) => {
    const active = matching(query.query)[query.index];

    return {
      'aria-autocomplete': 'list',
      'aria-controls': id,
      ...(active && { 'aria-activedescendant': itemId(active) })
    };
  });

  useEffect(() => {
    // First in line, so the menu's keys win over the editor's while it is open.
    editor.registerPlugin(
      slashPlugin({
        choices: (query) => choices(query),
        choose: (query) => choose(query),
        attributes: (query) => attributes(query)
      }),
      (plugin, plugins) => [plugin, ...plugins]
    );

    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(slashKey);
    };
  }, [editor]);

  const visible = slash ? matchingSections(sections, slash.query) : [];

  return (
    slash &&
    visible.length > 0 && (
      <SlashPopup
        id={id}
        label={label}
        editor={editor}
        from={slash.from}
        activeId={itemId(visible.flatMap((section) => section.items)[slash.index]!)}
        sections={visible}
        itemId={itemId}
        onChoose={(item) => run(slash, item)}
      />
    )
  );
}

function SlashPopup({
  id,
  label,
  editor,
  from,
  activeId,
  sections,
  itemId,
  onChoose
}: {
  id: string;
  label: string;
  editor: Editor;
  from: number;
  activeId: string;
  sections: SlashSection[];
  itemId: (item: SlashItem) => string;
  onChoose: (item: SlashItem) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const anchor = useMemo(
    () => ({
      contextElement: editor.view.dom,
      getBoundingClientRect: () => {
        const { left, top, bottom } = editor.view.coordsAtPos(from);

        return new DOMRect(left, top, 0, bottom - top);
      }
    }),
    [editor, from]
  );

  useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(activeId)}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) editor.view.dispatch(editor.state.tr.setMeta(slashKey, { close: true }));
      }}
    >
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          align="start"
          sideOffset={6}
          className="study-menu-positioner"
        >
          <Popover.Popup
            data-study-ui-portal=""
            className="study-menu-popup writing-slash-menu"
            initialFocus={false}
            finalFocus={false}
            render={<div role="presentation" />}
          >
            <div ref={list} id={id} role="listbox" aria-label={label} className="study-menu-scroll">
              {sections.map((section, index) => (
                <div key={section.label} role="group" aria-labelledby={`${id}-section-${index}`}>
                  <div id={`${id}-section-${index}`} className="writing-slash-section">
                    {section.label}
                  </div>
                  {section.items.map((item) => (
                    <button
                      type="button"
                      tabIndex={-1}
                      key={item.id}
                      id={itemId(item)}
                      role="option"
                      aria-selected={itemId(item) === activeId}
                      data-highlighted={itemId(item) === activeId || undefined}
                      className="study-menu-item"
                      // Keeps the caret, and so the slash, where the person left it.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onChoose(item)}
                    >
                      <item.Icon aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.hint && (
                        <kbd className="writing-slash-hint" aria-hidden="true">
                          {item.hint}
                        </kbd>
                      )}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
