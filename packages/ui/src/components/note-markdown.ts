import type { Editor, JSONContent } from '@tiptap/core';

/**
 * Markdown the serializer cannot produce from a document. Unicode reserves these noncharacters
 * for internal use, so they stand in for that syntax until the text around it is escaped.
 */
const ENTITY = '\uFDD0';

const BREAK = '\uFDD1';

const DOLLAR = '\uFDD2';

const BLANK = '\uFDD3';

const lists = new Set(['bulletList', 'orderedList', 'taskList']);

const delimited = new Set(['bold', 'italic', 'strike']);

const punctuated = new Set(['underline', 'code', 'link']);

const inlineFormula = /\$(?![\s$])[^\n$]*?[^\\\s]\$(?!\d)/;

/** Saves a note so that opening it again shows the same document. */
export function noteMarkdown(editor: Editor) {
  if (editor.isEmpty && !hasTable(editor)) return '';

  return editor.markdown
    ? editor.markdown
        .serialize(preserve(editor.getJSON()))
        .replace(new RegExp(`${ENTITY}(.)`, 'gsu'), (_, value) => `&#${value.codePointAt(0)};`)
        .replaceAll(BREAK, '<br>')
        .replaceAll(DOLLAR, '\\$')
        .replaceAll(BLANK, '&nbsp;')
    : '';
}

function hasTable(editor: Editor) {
  let found = false;

  editor.state.doc.descendants((node) => {
    found ||= node.type.name === 'table';

    return !found;
  });

  return found;
}

function preserve(node: JSONContent, parent?: JSONContent): JSONContent {
  const { content } = node;

  if (!content || node.type === 'codeBlock') return node;

  if (content.some(({ type }) => type === 'text' || type === 'hardBreak'))
    return { ...node, content: separateMarks(literalDollars(lineBreaks(node, parent))) };

  return {
    ...node,
    content: content.map((child, index) =>
      separatesLists(content, index)
        ? { ...child, content: [{ type: 'text', text: BLANK }] }
        : preserve(child, node)
    )
  };
}

/** Markdown joins two lists that only blank lines separate. */
function separatesLists(siblings: JSONContent[], index: number) {
  const isList = (node?: JSONContent) => lists.has(node?.type ?? '');

  return (
    siblings[index]?.type === 'paragraph' &&
    !siblings[index].content?.length &&
    isList(siblings[index - 1]) &&
    isList(siblings[index + 1])
  );
}

/** A line ending only breaks a line between two pieces of text in an ordinary paragraph. */
function lineBreaks(block: JSONContent, parent?: JSONContent): JSONContent[] {
  const content = block.content ?? [];
  const isText = (node?: JSONContent) => node !== undefined && node.type !== 'hardBreak';
  const ordinary =
    block.type === 'paragraph' && (parent?.type === 'doc' || parent?.type === 'blockquote');

  return content.map((node, index) =>
    node.type !== 'hardBreak' ||
    (ordinary && isText(content[index - 1]) && isText(content[index + 1]))
      ? node
      : { type: 'text', text: BREAK }
  );
}

/** Dollar signs typed as text, such as prices, would otherwise open as a formula. */
function literalDollars(content: JSONContent[]) {
  if (!inlineFormula.test(content.map(({ text }) => text ?? ' ').join(''))) return content;

  return content.map((node) =>
    node.text && !hasMark(node, 'code')
      ? { ...node, text: node.text.replaceAll('$', DOLLAR) }
      : node
  );
}

/**
 * Markdown ignores a closing delimiter between punctuation and a letter, as in `**(ATP)**ase`,
 * and an opening one the other way round. Writing the letter as an entity keeps the formatting.
 */
function separateMarks(content: JSONContent[]) {
  const result = content.map((node) => ({ ...node }));

  for (let index = 1; index < content.length; index++) {
    const before = content[index - 1];
    const after = content[index];

    if (edgeIsPunctuation(before, -1) && changesMark(before, after) && startsWithLetter(after))
      result[index].text = ENTITY + result[index].text;

    if (edgeIsPunctuation(after, 0) && changesMark(after, before) && endsWithLetter(before))
      result[index - 1].text = result[index - 1].text?.replace(/.$/su, `${ENTITY}$&`);
  }

  return result;
}

const hasMark = (node: JSONContent, type: string) =>
  node.marks?.some((mark) => mark.type === type) ?? false;

const changesMark = (from: JSONContent, to: JSONContent) =>
  from.marks?.some(({ type }) => delimited.has(type) && !hasMark(to, type)) ?? false;

const edgeIsPunctuation = (node: JSONContent, edge: 0 | -1) =>
  node.type !== 'text' ||
  /[\p{P}\p{S}\uFDD1\uFDD2]/u.test(node.text?.at(edge) ?? '') ||
  (node.marks?.some(({ type }) => punctuated.has(type)) ?? false);

const startsWithLetter = (node: JSONContent) =>
  !hasMark(node, 'code') && /^[\p{L}\p{M}\p{N}]/u.test(node.text ?? '');

const endsWithLetter = (node: JSONContent) =>
  !hasMark(node, 'code') && /[\p{L}\p{M}\p{N}]$/u.test(node.text ?? '');
