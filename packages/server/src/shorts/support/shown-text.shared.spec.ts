import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { shown, shownExactly } from './shown-text.shared.ts';

const heading = shown(40, 'A heading.');

const accepts = (text: string) => heading.safeParse(text).success;

test('a writer is asked for one length and may go a quarter over it', () => {
  expect(z.toJSONSchema(heading)).toMatchObject({ description: 'A heading.', maxLength: 40 });
  expect(accepts('a'.repeat(50))).toBe(true);
  expect(accepts('a'.repeat(51))).toBe(false);
});

test.each([
  ['wide characters take the room of one and a half', '光', 33],
  ['capitals have nothing to spare', 'A', 40],
  ['Cyrillic letters have nothing to spare', 'я', 40]
])('%s', (_name, character, most) => {
  expect(accepts(character.repeat(most))).toBe(true);
  expect(accepts(character.repeat(most + 1))).toBe(false);
});

test('a place without room to spare keeps to its length', () => {
  const cell = shownExactly(16, 'A cell.');

  expect(cell.safeParse('a'.repeat(16)).success).toBe(true);
  expect(cell.safeParse('a'.repeat(17)).success).toBe(false);
});

test('whoever wrote too much is told the length that was asked, and how wide text counts', () => {
  const messageOf = (text: string) => heading.safeParse(text).error?.issues[0]?.message;

  expect(messageOf('a'.repeat(60))).toBe('Use at most 40 characters.');
  expect(messageOf('光'.repeat(36))).toMatch(/at most 40 .* one and a half/);
});

test('space around and between words is not part of the text', () => {
  expect(heading.parse('  Why \n Venus   turns ')).toBe('Why Venus turns');
});
