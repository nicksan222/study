/** @file Renders canonical document blocks as the Markdown a notebook body stores. */

import type { BlockContent, Document, Inline } from '../entities/document.entity.ts';

type Mark = Extract<Inline, { type: 'text' }>['marks'][number];

const markDelimiters: Partial<Record<Mark, string>> = {
  strong: '**',
  emphasis: '*',
  strike: '~~'
};

/** Escapes characters Markdown would read as syntax inside ordinary text. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\\`*_[\]<>|~$]/g, '\\$&')
    .replace(/^([ \t]{0,3})(#{1,6}|[-+])(?=[ \t]|$)/gm, '$1\\$2')
    .replace(/^([ \t]{0,3}\d{1,9})([.)])(?=[ \t]|$)/gm, '$1\\$2')
    .replace(/^([ \t]{0,3})(=+|-+)[ \t]*$/gm, '$1\\$2');
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const padding = text.startsWith('`') || text.endsWith('`') ? ' ' : '';

  return `${fence}${padding}${text}${padding}${fence}`;
}

/** Wraps `text` in its emphasis marks, keeping surrounding spaces outside the delimiters. */
function marked(text: string, marks: readonly Mark[]): string {
  if (marks.includes('code')) return codeSpan(text);

  const escaped = escapeMarkdown(text);
  const match = /^(\s*)(.*?)(\s*)$/s.exec(escaped)!;
  const [, before, body, after] = match;

  if (!body) return escaped;

  const delimiters = marks.flatMap((mark) => markDelimiters[mark] ?? []);
  const open = delimiters.join('');
  const close = [...delimiters].reverse().join('');

  return `${before}${open}${body}${close}${after}`;
}

function linkHref(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

function inlineMarkdown(inlines: readonly Inline[]): string {
  return inlines
    .map((inline) => {
      switch (inline.type) {
        case 'text':
          return marked(inline.text, inline.marks);
        case 'link': {
          const label = marked(inline.text, inline.marks ?? []) || escapeMarkdown(inline.href);

          return `[${label}](${linkHref(inline.href)})`;
        }
        case 'math':
          return inline.text.trim() ? `$${inline.text.trim()}$` : '';
        case 'break':
          return '\n';
      }
    })
    .join('')
    .trim();
}

function fence(code: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));

  return '`'.repeat(longest + 1);
}

function tableCell(paragraphs: readonly (readonly Inline[])[]): string {
  return paragraphs
    .map((paragraph) => inlineMarkdown(paragraph).replace(/\n/g, ' '))
    .filter(Boolean)
    .join(' ');
}

function tableMarkdown(content: Extract<BlockContent, { type: 'table' }>): string {
  const rows = content.rows.map((row) => row.cells.map((cell) => tableCell(cell.paragraphs)));
  const width = Math.max(0, ...rows.map((row) => row.length));

  if (!width) return '';

  const padded = rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]);
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const [head = [], ...body] = padded;

  return [line(head), line(Array<string>(width).fill('---')), ...body.map(line)].join('\n');
}

function listMarkdown(content: Extract<BlockContent, { type: 'list_item' }>): string {
  const counters = new Map<number, number>();

  return content.items
    .map((item) => {
      for (const depth of counters.keys()) if (depth > item.depth) counters.delete(depth);

      const number = item.continuation
        ? (counters.get(item.depth) ?? item.start)
        : item.ordered
          ? (counters.get(item.depth) ?? item.start - 1) + 1
          : 0;

      if (item.ordered) counters.set(item.depth, number);

      const marker = item.ordered ? `${number}.` : '-';
      const indent = '   '.repeat(item.depth);
      const text = inlineMarkdown(item.inlines).replace(/\n/g, `\n${indent}   `);

      return item.continuation ? `${indent}   ${text}` : `${indent}${marker} ${text}`;
    })
    .join('\n');
}

function codeMarkdown(content: Extract<BlockContent, { type: 'code' }>): string {
  if (!content.code.trim()) return '';

  const delimiter = fence(content.code);

  return `${delimiter}${content.language ?? ''}\n${content.code.replace(/\n$/, '')}\n${delimiter}`;
}

function referenceMarkdown(content: Extract<BlockContent, { type: 'reference' }>): string {
  const label = inlineMarkdown(content.inlines);

  return label ? `[${label}](${linkHref(content.href)})` : '';
}

function headingMarkdown(content: Extract<BlockContent, { type: 'heading' }>): string {
  const text = inlineMarkdown(content.inlines).replace(/\n/g, ' ');

  return text ? `${'#'.repeat(content.level)} ${text}` : '';
}

type BlockOf<Type extends BlockContent['type']> = BlockContent extends infer Block
  ? Block extends { type: infer Kind }
    ? Type extends Kind
      ? Block
      : never
    : never
  : never;

/** Each block type as Markdown; empty when it has nothing a note can show. */
const blockMarkdown: {
  readonly [Type in BlockContent['type']]: (content: BlockOf<Type>) => string;
} = {
  paragraph: (content) => inlineMarkdown(content.inlines),
  segment: (content) => inlineMarkdown(content.inlines),
  reference: referenceMarkdown,
  heading: headingMarkdown,
  list_item: listMarkdown,
  table: tableMarkdown,
  code: codeMarkdown,
  math: (content) => (content.expression.trim() ? `$$\n${content.expression.trim()}\n$$` : ''),
  image: (content) => (content.alt.trim() ? `*${escapeMarkdown(content.alt.trim())}*` : '')
};

function blockContentMarkdown<Type extends BlockContent['type']>(content: BlockOf<Type>): string {
  const render = blockMarkdown[content.type as Type] as (content: BlockOf<Type>) => string;

  return render(content);
}

/** The document's blocks as one Markdown body, separated by blank lines. */
export function documentMarkdown(document: Pick<Document, 'blocks'>): string {
  return document.blocks
    .map((block) => blockContentMarkdown(block.content))
    .filter(Boolean)
    .join('\n\n');
}
