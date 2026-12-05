import fc from 'fast-check';
import { expect, test } from 'vite-plus/test';

import { anchorSchema, canonicalText, documentSchema } from '../entities/document.entity.ts';
import { decodeText } from './text.decoder.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

test('text decoding preserves UTF-8 byte anchors and markdown fences', () => {
  const result = decodeText({
    bytes: bytes('# Caffè\n\n```ts\nline\n\nmore\n```\n'),
    kind: 'text',
    mime: 'text/markdown'
  });

  expect(result.blocks.map((block) => block.kind)).toStrictEqual(['heading', 'code']);
  expect(result.blocks[1]!.anchor).toStrictEqual({
    type: 'text',
    lineStart: 3,
    lineEnd: 7,
    start: 10,
    end: 31
  });
  expect(() =>
    decodeText({ bytes: new Uint8Array([255]), kind: 'text', mime: 'text/plain' })
  ).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
});

test('Markdown retains nested lists, cell boundaries, code language and inline formatting', () => {
  const markdown = decodeText({
    kind: 'text',
    mime: 'text/markdown',
    bytes: bytes(
      '# **Title**\n\n3. Parent\n   - *Child*\n\nA | B\n--- | ---\nOne | Two\n\n```ts\nlet n = 1;\n```\n'
    )
  });

  expect(documentSchema.safeParse(markdown).success).toBe(true);
  expect(markdown.blocks.map((block) => block.text)).toStrictEqual([
    'Title',
    'Parent\nChild',
    'A | B\nOne | Two',
    'let n = 1;'
  ]);
  const list = markdown.blocks[1]!.content;
  const code = markdown.blocks[3]!.content;

  expect(list.type === 'list_item' && list.items[1]!.depth).toBe(1);
  expect(code.type === 'code' && code.language).toBe('ts');
  expect(markdown.meta.omissions).toContain('unsupported_markup');

  for (const block of markdown.blocks) expect(block.text).toBe(canonicalText(block.content));
});

test('anchors reject nonfinite, fractional, reversed and nonpositive locations', () => {
  for (const anchor of [
    { type: 'page', page: 0 },
    { type: 'page', page: Infinity },
    { type: 'time', startMs: 1.5, endMs: 2 },
    { type: 'time', startMs: 4, endMs: 3 },
    { type: 'text', lineStart: 2, lineEnd: 1, start: 0, end: 1 },
    { type: 'text', lineStart: 1, lineEnd: 2, start: 4, end: 2 },
    { type: 'slide', index: NaN }
  ])
    expect(anchorSchema.safeParse(anchor).success, JSON.stringify(anchor)).toBe(false);
});

test('generated Unicode paragraphs retain exact UTF-8 source anchor slices', () => {
  const paragraph = fc
    .string({ unit: 'grapheme', maxLength: 30 })
    .map((value) => `P:${value.replace(/[\r\n]/g, ' ')}:Q`);

  fc.assert(
    fc.property(
      fc.array(paragraph, { minLength: 1, maxLength: 5 }),
      fc.boolean(),
      fc.boolean(),
      (paragraphs, bom, newline) => {
        const input = bytes(`${bom ? '﻿' : ''}${paragraphs.join('\n\n')}${newline ? '\n' : ''}`);
        const document = decodeText({ bytes: input, kind: 'text', mime: 'text/plain' });
        let previousEnd = bom ? 3 : 0;

        expect(document.blocks).toHaveLength(paragraphs.length);

        for (const [index, block] of document.blocks.entries()) {
          if (block.anchor.type !== 'text') throw new Error('expected a text anchor');

          expect(block.anchor.start).toBeGreaterThanOrEqual(previousEnd);
          expect(block.anchor.end).toBeLessThanOrEqual(input.length);
          const raw = paragraphs[index]! + (index < paragraphs.length - 1 || newline ? '\n' : '');

          expect(new TextDecoder().decode(input.slice(block.anchor.start, block.anchor.end))).toBe(
            raw
          );
          expect(block.text).toBe(paragraphs[index]);
          previousEnd = block.anchor.end;
        }
      }
    ),
    { numRuns: 100 }
  );
});
