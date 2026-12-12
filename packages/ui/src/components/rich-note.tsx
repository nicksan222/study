import {
  BoldIcon,
  UnderlineIcon,
  StrikethroughIcon,
  ExpandIcon,
  ClearFormattingIcon,
  ItalicIcon,
  BulletListIcon,
  NumberedListIcon,
  BlockquoteIcon,
  CodeBlockIcon,
  UndoIcon,
  RedoIcon
} from '@study/icons';
import { generateText, Node } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { Table, TableKit } from '@tiptap/extension-table';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { renderToReactElement } from '@tiptap/static-renderer/pm/react';
import {
  cloneElement,
  isValidElement,
  createContext,
  Fragment,
  useContext,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

import { Button } from './button';
import { captureEditorSelection, restoreEditorNodeSelection } from './editor-selection';
import type { RichNoteSelection } from './editor-selection';
import { insertEditorText } from './editor-text';
import type { EditorTextOptions } from './editor-text';
import { Menu, MenuTrigger, MenuPopup, MenuItem } from './menu';
import { blockNoteMath, inlineNoteMath, NoteMath } from './note-math';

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

const notebookReadingExtensions = [
  ...readingExtensions,
  TableKit.configure({ table: false }),
  readingTable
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

export type RichNoteLabels = Record<
  | 'formatting'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'paragraph'
  | 'textStyle'
  | 'clear'
  | 'heading'
  | 'subheading'
  | 'bullets'
  | 'numbered'
  | 'quote'
  | 'code'
  | 'undo'
  | 'redo',
  string
>;

export type { RichNoteSelection } from './editor-selection';

export type RichNoteEditorHandle = {
  insertPlainText: (text: string, options?: EditorTextOptions) => void;
  focusEnd?: () => void;
  selection: () => RichNoteSelection;
  restoreSelection: (selection: RichNoteSelection, options?: { focus: boolean }) => void;
};

/** Edits Markdown through Tiptap while keeping the caller's versioned text as the only persisted value. */
export function RichNoteEditor({
  ref,
  value,
  onChange,
  label,
  placeholder,
  labels,
  toolbarEnd,
  variant,
  disabled = false,
  spellcheck = true,
  fontSize = 16
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  labels: RichNoteLabels;
  toolbarEnd?: ReactNode;
  variant?: 'notebook' | 'writing';
  ref?: Ref<RichNoteEditorHandle>;
  disabled?: boolean;
  spellcheck?: boolean;
  fontSize?: number;
}) {
  const latest = useRef(value);
  const documentStyle = variant !== undefined;
  const editor = useEditor({
    extensions: [
      ...(documentStyle ? notebookReadingExtensions : extensions),
      Markdown.configure({ markedOptions: { breaks: true } })
    ],
    content: value,
    contentType: 'markdown',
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
      focusEnd: () => {
        editor.commands.focus('end');
      },
      selection: () => captureRichNoteSelection(editor),
      restoreSelection: (selection, { focus } = { focus: true }) =>
        restoreRichNoteSelection(editor, selection, focus)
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
      labels={labels}
      disabled={disabled}
      toolbarEnd={toolbarEnd}
      mode={variant === 'writing' ? 'minimal' : undefined}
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
  mode?: 'minimal' | 'read-only';
  controls?: ReactNode;
  notice?: ReactNode;
  children?: ReactNode;
  spellcheck?: boolean;
  fontSize?: number;
}) {
  useRichNotePreferences(editor, disabled, spellcheck, fontSize);
  const readOnly = mode === 'read-only';
  const minimal = mode === 'minimal';

  return (
    <div className="rich-note-editor" data-disabled={(disabled && !readOnly) || undefined}>
      {!readOnly && (
        <div className="rich-note-ribbon" data-minimal={minimal || undefined}>
          {!minimal && (
            <RichNoteFormatting
              editor={editor}
              labels={labels}
              disabled={disabled}
              structured={structured}
              controls={controls}
            />
          )}
          {toolbarEnd && <div className="rich-note-toolbar-end">{toolbarEnd}</div>}
        </div>
      )}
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

function RichNoteFormatting({
  editor,
  labels,
  disabled,
  structured = false,
  controls
}: {
  editor: Editor;
  labels: RichNoteLabels;
  disabled: boolean;
  structured?: boolean;
  controls?: ReactNode;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      italic: current.isActive('italic'),
      heading: current.isActive('heading', { level: 1 }),
      subheading: current.isActive('heading', { level: 2 }),
      bullets: current.isActive('bulletList'),
      numbered: current.isActive('orderedList'),
      quote: current.isActive('blockquote'),
      code: current.isActive('codeBlock'),
      undo: current.can().undo(),
      redo: current.can().redo()
    })
  });
  const actions = [
    { id: 'bold', Icon: BoldIcon, run: () => editor.chain().focus().toggleBold().run() },
    { id: 'italic', Icon: ItalicIcon, run: () => editor.chain().focus().toggleItalic().run() },
    {
      id: 'underline',
      Icon: UnderlineIcon,
      run: () => editor.chain().focus().toggleUnderline().run()
    },
    {
      id: 'strike',
      Icon: StrikethroughIcon,
      run: () => editor.chain().focus().toggleStrike().run()
    },
    {
      id: 'bullets',
      Icon: BulletListIcon,
      run: () => editor.chain().focus().toggleBulletList().run()
    },
    {
      id: 'numbered',
      Icon: NumberedListIcon,
      run: () => editor.chain().focus().toggleOrderedList().run()
    },
    {
      id: 'quote',
      Icon: BlockquoteIcon,
      run: () => editor.chain().focus().toggleBlockquote().run()
    },
    { id: 'code', Icon: CodeBlockIcon, run: () => editor.chain().focus().toggleCodeBlock().run() }
  ] as const;

  return (
    <div className="rich-note-toolbar" role="group" aria-label={labels.formatting}>
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="ghost-muted"
              size="sm"
              disabled={disabled}
              aria-label={`${labels.textStyle}: ${labels[state.heading ? 'heading' : state.subheading ? 'subheading' : 'paragraph']}`}
            />
          }
        >
          {labels[state.heading ? 'heading' : state.subheading ? 'subheading' : 'paragraph']}
          <ExpandIcon size={14} aria-hidden="true" />
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuItem onClick={() => editor.chain().focus().setParagraph().run()}>
            {labels.paragraph}
          </MenuItem>
          <MenuItem onClick={() => editor.chain().focus().setHeading({ level: 1 }).run()}>
            {labels.heading}
          </MenuItem>
          <MenuItem onClick={() => editor.chain().focus().setHeading({ level: 2 }).run()}>
            {labels.subheading}
          </MenuItem>
        </MenuPopup>
      </Menu>
      <span className="rich-note-toolbar-divider" aria-hidden="true" />
      {actions
        .filter(({ id }) => !structured || (id !== 'underline' && id !== 'quote'))
        .map(({ id, Icon, run }) => (
          <Fragment key={id}>
            {id === 'bullets' && <span className="rich-note-toolbar-divider" aria-hidden="true" />}
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={labels[id]}
              title={labels[id]}
              aria-pressed={state[id]}
              disabled={disabled}
              onClick={run}
            >
              <Icon size={16} aria-hidden="true" />
            </Button>
          </Fragment>
        ))}
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={labels.clear}
        title={labels.clear}
        disabled={disabled}
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
      >
        <ClearFormattingIcon size={16} aria-hidden="true" />
      </Button>
      {controls}
      <span className="rich-note-toolbar-divider" aria-hidden="true" />
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={labels.undo}
        title={labels.undo}
        disabled={disabled || !state.undo}
        onClick={() => editor.chain().focus().undo().run()}
      >
        <UndoIcon size={16} aria-hidden="true" />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={labels.redo}
        title={labels.redo}
        disabled={disabled || !state.redo}
        onClick={() => editor.chain().focus().redo().run()}
      >
        <RedoIcon size={16} aria-hidden="true" />
      </Button>
    </div>
  );
}
