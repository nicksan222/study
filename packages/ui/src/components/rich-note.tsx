import { generateText, Node } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { Table, TableKit } from '@tiptap/extension-table';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { renderToReactElement } from '@tiptap/static-renderer/pm/react';
import {
  cloneElement,
  isValidElement,
  createContext,
  useContext,
  useId,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

import { captureEditorSelection, restoreEditorNodeSelection } from './editor-selection';
import type { RichNoteSelection } from './editor-selection';
import { editorSettled } from './editor-settled';
import { insertEditorText } from './editor-text';
import type { EditorTextOptions } from './editor-text';
import { noteChecklist } from './note-checklist';
import { blockNoteMath, inlineNoteMath, NoteMath, writingNoteMath } from './note-math';
import { RichNoteFormatting } from './rich-note-formatting';
import type { RichNoteLabels } from './rich-note-labels';
import type { WritingEditorLabels, WritingInsertAction } from './writing-editor-types';
import { insertNoteQuote } from './writing-quote';
import type { RichNoteQuote } from './writing-quote';
import { WritingTools } from './writing-tools';

/** Paragraph markers escape only in saved Markdown; actual formatting and code keep their own serializers. */
const noteStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== 'paragraph') return extension;

      return extension.extend({
        renderMarkdown(node, helpers, context) {
          const value = this.parent?.(node, helpers, context) ?? '';

          const escaped = value
            .replace(
              /^([ \t]{0,3})(?:(\d{1,9})([.)])(?=\s|$)|([#+=-]))/gm,
              (_match, indent, number, punctuation, marker) =>
                `${indent}${number ?? ''}\\${punctuation ?? marker}`
            )
            .replace(/^([ \t]*)\$\$/gm, '$1\\$\\$');

          return escapeImplicitLinks(escaped);
        }
      });
    });
  }
});

const extensions = [noteStarterKit.configure({ link: { openOnClick: false } }), blockNoteMath];

const markdown = new MarkdownManager({ extensions, markedOptions: { breaks: true } });

type InlineTokens = ReturnType<typeof markdown.instance.Lexer.lexInline>;

/** Unmarked URL text stays literal after saving; existing Markdown links use the default parser. */
function escapeImplicitLinks(value: string) {
  if (!/https?:\/\/|ftp:\/\/|www\.|@/i.test(value)) return value;

  return escapeInlineLinks(value, markdown.instance.Lexer.lexInline(value));
}

function escapeInlineLinks(source: string, tokens: InlineTokens) {
  let result = '';
  let cursor = 0;

  for (const token of tokens) {
    const start = source.indexOf(token.raw, cursor);

    if (start < 0) return source;

    result += source.slice(cursor, start) + escapeInlineLink(token);
    cursor = start + token.raw.length;
  }

  return result + source.slice(cursor);
}

function escapeInlineLink(token: InlineTokens[number]): string {
  if (token.type === 'link') {
    if (token.raw.startsWith('[') || token.raw.startsWith('<')) return token.raw;

    return token.raw.replace(/^(www)\.|([:@])/i, (_, www, punctuation) =>
      www ? `${www}\\.` : `\\${punctuation}`
    );
  }

  return 'tokens' in token && token.tokens ? escapeInlineLinks(token.raw, token.tokens) : token.raw;
}

const readingExtensions = [...extensions, inlineNoteMath];

const readingMarkdown = new MarkdownManager({
  extensions: readingExtensions,
  markedOptions: { breaks: true }
});

// The default lexer already emits GFM tables. Keep the extension's optional
// tokenizer from registering on the shared MarkdownManager lexer.
const readingTable = Node.create({ ...Table.config, markdownTokenizer: undefined }).configure({
  renderWrapper: true
});

const notebookTables = [TableKit.configure({ table: false }), readingTable];

const notebookReadingExtensions = [...readingExtensions, ...notebookTables, ...noteChecklist()];

/** Reads and saves the same Markdown as the notebook, with controls for editing it in place. */
const writingExtensions = (labels: WritingEditorLabels) => [
  noteStarterKit.configure({ link: { openOnClick: false } }),
  ...writingNoteMath,
  ...notebookTables,
  ...noteChecklist(labels.checklistItem)
];

const notebookMarkdown = new MarkdownManager({
  extensions: notebookReadingExtensions,
  markedOptions: { breaks: true }
});

function isPlainText(document: JSONContent, value: string) {
  const paragraphs: string[] = [];

  for (const block of document.content ?? []) {
    if (block.type !== 'paragraph') return false;

    const inlines = (block.content ?? []).map(plainInlineText);

    if (inlines.includes(undefined)) return false;

    paragraphs.push(inlines.join(''));
  }

  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ');

  // Escapes and entities also count as Markdown when parsing changes the visible text.
  return normalize(paragraphs.join('\n')) === normalize(value);
}

function plainInlineText(node: JSONContent) {
  if (node.type === 'hardBreak') return '\n';

  if (node.type === 'text' && !node.marks?.length) return node.text;

  return undefined;
}

/** Uses the same Markdown parser to label a note without formatting syntax. */
export function RichNoteSummary({ value, fallback }: { value: string; fallback?: ReactNode }) {
  const text = useMemo(() => {
    const first = markdown.parse(value).content?.[0];

    return first
      ? generateText({ type: 'doc', content: [first] }, extensions)
          .trim()
          .split('\n')[0]
      : '';
  }, [value]);

  return text || fallback;
}

/** Lists a note's top-level headings in the order the editor renders them. */
export function richNoteHeadings(value: string) {
  return (markdown.parse(value).content ?? []).flatMap((block) =>
    block.type === 'heading'
      ? [generateText({ type: 'doc', content: [block] }, extensions).trim()].filter(Boolean)
      : []
  );
}

/** Brings the editor heading at an index from {@link richNoteHeadings} into view. */
export function revealRichNoteHeading(container: HTMLElement | null, index: number) {
  const heading = container?.querySelectorAll<HTMLElement>(
    '.ProseMirror > :is(h1, h2, h3, h4, h5, h6)'
  )[index];

  heading?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start'
  });
}

export type { RichNoteLabels } from './rich-note-labels';

export type { RichNoteSelection } from './editor-selection';

/** The exact document, and the caret while it has focus, for continuing in another editor. Markdown would lose detail. */
export type RichNoteSnapshot = { document: JSONContent; selection?: RichNoteSelection };

export type RichNoteEditorHandle = {
  insertPlainText: (text: string, options?: EditorTextOptions) => void;
  selection: () => RichNoteSelection;
  snapshot?: () => RichNoteSnapshot;
  restoreSelection: (
    selection: RichNoteSelection,
    options?: { focus: boolean; reveal?: boolean }
  ) => void;
  /** Resolves when no menu, dialog or composed character would be lost with this editor. */
  settled?: () => Promise<void>;
  insertQuote?: (quote: RichNoteQuote) => void;
};

/** Edits Markdown through Tiptap while keeping the caller's versioned text as the only persisted value. */
export function RichNoteEditor({
  ref,
  value,
  resume,
  onChange,
  label,
  placeholder,
  toolbarEnd,
  disabled = false,
  spellcheck = true,
  fontSize = 16,
  ...editing
}: {
  value: string;
  /** Starts from another editor's document, which `value` is the Markdown of. */
  resume?: RichNoteSnapshot;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  toolbarEnd?: ReactNode;
  ref?: Ref<RichNoteEditorHandle>;
  disabled?: boolean;
  spellcheck?: boolean;
  fontSize?: number;
} & (
  | { variant?: 'notebook'; labels: RichNoteLabels }
  | { variant: 'writing'; labels: WritingEditorLabels; insertActions?: WritingInsertAction[] }
)) {
  const latest = useRef(value);
  const documentStyle = editing.variant !== undefined;
  const [documentExtensions] = useState(() => {
    if (editing.variant === 'writing') return writingExtensions(editing.labels);

    return documentStyle ? notebookReadingExtensions : extensions;
  });
  const editor = useEditor({
    extensions: [...documentExtensions, Markdown.configure({ markedOptions: { breaks: true } })],
    content: resume?.document ?? value,
    contentType: resume ? 'json' : 'markdown',
    textDirection: documentStyle ? 'auto' : undefined,
    editable: !disabled,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': label,
        'aria-multiline': 'true',
        'data-placeholder': placeholder,
        spellcheck: String(spellcheck),
        style: `font-size: ${fontSize}px`
      }
    },
    onUpdate: ({ editor: current }) => {
      latest.current = current.isEmpty ? '' : current.getMarkdown();
      onChange(latest.current);
    }
  });

  useImperativeHandle(
    ref,
    () => ({
      insertPlainText: (text, options) => insertEditorText(editor, text, options),
      selection: () => captureRichNoteSelection(editor),
      snapshot: () => ({
        document: editor.getJSON(),
        selection: editor.view.hasFocus() ? captureRichNoteSelection(editor) : undefined
      }),
      restoreSelection: (selection, { focus, reveal } = { focus: true }) => {
        restoreRichNoteSelection(editor, selection, focus);

        if (reveal) editor.commands.scrollIntoView();
      },
      settled: () => editorSettled(editor),
      insertQuote: (quote) => insertNoteQuote(editor, quote)
    }),
    [editor]
  );

  useLayoutEffect(() => {
    if (latest.current === value) return;

    latest.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }, [editor, value]);

  return (
    <RichNoteEditorSurface
      editor={editor}
      labels={editing.labels}
      disabled={disabled}
      toolbarEnd={toolbarEnd}
      tools={
        editing.variant === 'writing' && (
          <WritingTools
            editor={editor}
            labels={editing.labels}
            disabled={disabled}
            insertActions={editing.insertActions}
            end={toolbarEnd}
          />
        )
      }
      spellcheck={spellcheck}
      fontSize={fontSize}
    />
  );
}

function captureRichNoteSelection(editor: Editor): RichNoteSelection {
  const captured = captureEditorSelection(editor);

  if (captured.kind === 'node') return captured;

  const selection = window.getSelection();
  const root = editor.view.dom;

  if (
    selection?.anchorNode &&
    selection.focusNode &&
    root.contains(selection.anchorNode) &&
    root.contains(selection.focusNode)
  )
    return {
      kind: 'text',
      anchor: editor.view.posAtDOM(selection.anchorNode, selection.anchorOffset),
      head: editor.view.posAtDOM(selection.focusNode, selection.focusOffset)
    };

  return captured;
}

function restoreRichNoteSelection(editor: Editor, selection: RichNoteSelection, focus: boolean) {
  if (selection.kind === 'node') return restoreEditorNodeSelection(editor, selection, focus);

  const { anchor, head } = selection;
  const { doc, tr } = editor.state;
  const limit = (position: number) => Math.max(0, Math.min(position, doc.content.size));

  editor.view.dispatch(
    tr.setSelection(TextSelection.between(doc.resolve(limit(anchor)), doc.resolve(limit(head))))
  );

  if (focus) editor.view.focus();
}

export function RichNoteEditorSurface({
  editor,
  labels,
  disabled,
  toolbarEnd,
  structured = false,
  mode,
  tools,
  controls,
  notice,
  children,
  spellcheck = true,
  fontSize = 16
}: {
  editor: Editor;
  labels: RichNoteLabels;
  disabled: boolean;
  toolbarEnd?: ReactNode;
  structured?: boolean;
  mode?: 'read-only';
  /** Replaces the formatting ribbon. */
  tools?: ReactNode;
  controls?: ReactNode;
  notice?: ReactNode;
  children?: ReactNode;
  spellcheck?: boolean;
  fontSize?: number;
}) {
  useRichNotePreferences(editor, disabled, spellcheck, fontSize);
  const readOnly = mode === 'read-only';

  return (
    <div className="rich-note-editor" data-disabled={(disabled && !readOnly) || undefined}>
      {tools ||
        (!readOnly && (
          <div className="rich-note-ribbon">
            <RichNoteFormatting
              editor={editor}
              labels={labels}
              disabled={disabled}
              structured={structured}
              controls={controls}
            />
            {toolbarEnd && <div className="rich-note-toolbar-end">{toolbarEnd}</div>}
          </div>
        ))}
      {notice}
      {children ?? <EditorContent editor={editor} className="rich-note-content" />}
    </div>
  );
}

function useRichNotePreferences(
  editor: Editor,
  disabled: boolean,
  spellcheck: boolean,
  fontSize: number
) {
  useEffect(() => {
    editor.setEditable(!disabled, false);
    const attributes = editor.options.editorProps.attributes;
    const preferences = { spellcheck: String(spellcheck), style: `font-size: ${fontSize}px` };

    editor.setOptions({
      editorProps: {
        ...editor.options.editorProps,
        attributes:
          typeof attributes === 'function'
            ? (state) => ({ ...attributes(state), ...preferences })
            : { ...attributes, ...preferences }
      }
    });
  }, [disabled, editor, spellcheck, fontSize]);
}

const ReadingContext = createContext<{
  renderText?: (value: string) => ReactNode;
  streaming: boolean;
}>({ streaming: false });

type ReadingNodeProps = {
  node: ProseMirrorNode;
  parent?: ProseMirrorNode;
  children?: ReactNode;
};

// Stable renderer identities keep already visible words mounted between stream updates.
const readingNodeMapping = {
  doc: ({ children }: ReadingNodeProps) => <>{children}</>,
  paragraph: ({ children }: ReadingNodeProps) => <p>{children}</p>,
  heading: ({ node, children }: ReadingNodeProps) => {
    const Tag = `h${node.attrs.level}` as 'h1';

    return <Tag>{children}</Tag>;
  },
  bulletList: ({ children }: ReadingNodeProps) => <ul>{children}</ul>,
  orderedList: ({ node, children }: ReadingNodeProps) => (
    <ol start={node.attrs.start}>{children}</ol>
  ),
  listItem: ({ children }: ReadingNodeProps) => <li>{children}</li>,
  taskList: ({ children }: ReadingNodeProps) => <ul data-type="taskList">{children}</ul>,
  taskItem: function ReadingTask({ node, children }: ReadingNodeProps) {
    const text = useId();

    return (
      <li data-checked={node.attrs.checked}>
        <label>
          <input type="checkbox" checked={node.attrs.checked} disabled aria-labelledby={text} />
        </label>
        <div id={text}>{children}</div>
      </li>
    );
  },
  blockquote: ({ children }: ReadingNodeProps) => <blockquote>{children}</blockquote>,
  inlineNoteMath: ({ node }: ReadingNodeProps) => <NoteMath latex={node.attrs.latex} />,
  blockNoteMath: ({ node }: ReadingNodeProps) => <NoteMath latex={node.attrs.latex} display />,
  text: function ReadingText({ node, parent }: ReadingNodeProps) {
    const { renderText, streaming } = useContext(ReadingContext);
    const text = node.text ?? '';

    if (
      parent?.type.name === 'codeBlock' ||
      node.marks.some((mark) => mark.type.name === 'code' || mark.type.name === 'link')
    )
      return text;

    if (renderText) return renderText(text);

    return streaming
      ? Array.from(text.matchAll(/\S+\s*|\s+/g), (match) => (
          <span key={match.index} data-stream-word="">
            {match[0]}
          </span>
        ))
      : text;
  }
};

const readingMarkMapping = {
  bold: ({ children }: { children?: ReactNode }) => <strong>{children}</strong>,
  italic: ({ children }: { children?: ReactNode }) => <em>{children}</em>,
  strike: ({ children }: { children?: ReactNode }) => <s>{children}</s>,
  underline: ({ children }: { children?: ReactNode }) => <u>{children}</u>
};

/** Tiptap assigns traversal keys that shift on append; reading uses sibling positions. */
function stableReadingKeys(content: ReactNode): ReactNode {
  if (Array.isArray(content)) return content.map(stableReadingKeys);

  if (!isValidElement(content)) return content;

  const element = content as ReactElement<{ children?: ReactNode }>;
  const children = element.props.children;

  return cloneElement(
    element,
    { key: null },
    ...(Array.isArray(children) ? children : [children]).map((child, index) => {
      const stable = stableReadingKeys(child);

      return isValidElement(stable) ? cloneElement(stable, { key: index }) : stable;
    })
  );
}

/** Renders saved notes and live previews through the same math-aware Markdown parser. */
export function RichNoteContent({
  value,
  renderText,
  renderPlainText,
  variant,
  streaming = false
}: {
  value: string;
  renderText?: (value: string) => ReactNode;
  renderPlainText?: () => ReactNode;
  variant?: 'notebook';
  streaming?: boolean;
}) {
  const context = useMemo(() => ({ renderText, streaming }), [renderText, streaming]);
  const preservePlainText = !!renderPlainText;
  const content = useMemo(() => {
    const document = (variant === 'notebook' ? notebookMarkdown : readingMarkdown).parse(value);

    if (preservePlainText && isPlainText(document, value)) return undefined;

    return stableReadingKeys(
      renderToReactElement({
        extensions: variant === 'notebook' ? notebookReadingExtensions : readingExtensions,
        content: document,
        options: { nodeMapping: readingNodeMapping, markMapping: readingMarkMapping }
      })
    );
  }, [value, preservePlainText, variant]);

  if (content === undefined && renderPlainText) return renderPlainText();

  return (
    <ReadingContext value={context}>
      <div className="rich-note-content" data-variant={variant}>
        {content}
      </div>
    </ReadingContext>
  );
}
