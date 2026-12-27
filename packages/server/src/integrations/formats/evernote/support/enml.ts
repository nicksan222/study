/** Rewrites ENML, Evernote's note markup, as the Markdown that Study's text decoder reads. */
import { load } from 'cheerio';
import type { CheerioAPI } from 'cheerio';

import { checklistItem, markdownLink, markdownTable } from '../../../support/markdown-text.ts';

type Node = ReturnType<ReturnType<CheerioAPI['root']>['contents']>[number];

type EnmlOptions = {
  /** The name to leave where a file was embedded. */
  mediaName(hash: string): string;
};

const checkedStyle = /--en-checked:\s*true/;

function mark(value: string, marker: string) {
  const text = value.trim();

  // The decoder reads emphasis within one line and does not nest it.
  if (!text || /[\n*[\]]/.test(text)) return value;

  return value.replace(text, () => `${marker}${text}${marker}`);
}

export function enmlMarkdown(enml: string, { mediaName }: EnmlOptions) {
  const $ = load(enml, { xml: { xmlMode: false, recognizeSelfClosing: true } });

  const block = (node: Node) => `\n\n${children(node)}\n\n`;
  const list = (node: Node, depth: number): string => {
    const ordered = $(node).is('ol');
    const checklist = /--en-todo:\s*true/.test($(node).attr('style') ?? '');

    return $(node)
      .children()
      .toArray()
      .map((item, index) => {
        // Some clients write a nested list beside its item instead of inside it.
        if ($(item).is('ul,ol')) return list(item, depth + 1);

        const nested = $(item).children('ul,ol').toArray();
        const text = $(item)
          .contents()
          .toArray()
          .filter((child) => !nested.some((entry) => entry === child))
          .map(render)
          .join('')
          .replaceAll(/\s*\n\s*/g, ' ')
          .trim();
        const line = checklist
          ? checklistItem(text, checkedStyle.test($(item).attr('style') ?? ''))
          : `${ordered ? `${index + 1}.` : '-'} ${text}`;

        return [`${'  '.repeat(depth)}${line}`, ...nested.map((entry) => list(entry, depth + 1))]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n');
  };
  const code = (node: Node) => {
    const lines = $(node).children('div').toArray();
    const text = lines.length
      ? lines.map((line) => $(line).text().replace(/\n$/, '')).join('\n')
      : $(node).text();

    return `\n\n\`\`\`\n${text}\n\`\`\`\n\n`;
  };
  const table = (node: Node) =>
    `\n\n${markdownTable(
      $(node)
        .find('tr')
        .toArray()
        .map((row) => $(row).children('td,th').toArray().map(children))
    )}\n\n`;
  const heading = (node: Node, level: number) =>
    `\n\n${'#'.repeat(level)} ${children(node).replaceAll(/\s+/g, ' ').trim()}\n\n`;
  const link = (node: Node) => {
    const href = $(node).attr('href') ?? '';

    return /^(?:https?|mailto):/i.test(href) ? markdownLink($(node).text(), href) : children(node);
  };

  const elements: Record<string, (node: Node) => string> = {
    a: link,
    b: (node) => mark(children(node), '**'),
    strong: (node) => mark(children(node), '**'),
    i: (node) => mark(children(node), '*'),
    em: (node) => mark(children(node), '*'),
    br: () => '\n',
    hr: () => '\n\n',
    ul: (node) => `\n\n${list(node, 0)}\n\n`,
    ol: (node) => `\n\n${list(node, 0)}\n\n`,
    pre: code,
    table,
    p: block,
    blockquote: block,
    div: (node) =>
      /-en-codeblock:\s*true/.test($(node).attr('style') ?? '') ? code(node) : block(node),
    h1: (node) => heading(node, 1),
    h2: (node) => heading(node, 2),
    h3: (node) => heading(node, 3),
    h4: (node) => heading(node, 4),
    h5: (node) => heading(node, 5),
    h6: (node) => heading(node, 6),
    'en-todo': (node) => checklistItem('', $(node).is('[checked="true"]')),
    'en-media': (node) => `\n\n${mediaName($(node).attr('hash') ?? '')}\n\n`,
    // Encrypted passages can only be read in Evernote, so mark where they were.
    'en-crypt': () => '🔒',
    style: () => '',
    title: () => ''
  };

  function render(node: Node): string {
    if (node.type === 'text') return node.data.replaceAll(/\s+/g, ' ');

    return node.type === 'tag' ? (elements[node.name] ?? children)(node) : '';
  }

  function children(node: Node): string {
    return $(node).contents().toArray().map(render).join('');
  }

  return tidy(children($('en-note').get(0) ?? $.root().get(0)!));
}

/** Evernote wraps every line in a block, so blocks leave far more blank lines than they mean. */
function tidy(markdown: string) {
  return markdown
    .replaceAll(/[ \t]+$/gm, '')
    .replaceAll(/^ (?=\S)/gm, '')
    .replaceAll(/\n{3,}/g, '\n\n')
    .replaceAll(/^(- \[[ x]\].*)\n\n(?=- \[[ x]\])/gm, '$1\n')
    .trim();
}
