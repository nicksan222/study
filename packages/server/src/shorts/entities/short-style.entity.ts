import { z } from 'zod';

/** What each style looks like and suits, for whoever picks one. */
const looks = {
  storybook: 'cut-paper landscapes; for stories, history, nature and anything with people in it.',
  chalkboard: 'coloured chalk on a slate; for lessons, maths and reasoning step by step.',
  bold: 'loud poster type on flat colour; for facts, myths, numbers and quick revision.',
  notebook: 'pen and highlighter on a ruled page; for definitions, vocabulary and summaries.',
  blueprint: 'a technical drawing; for engineering, computing, anatomy and how things are built.'
} as const;

export type ShortStyle = keyof typeof looks;

export const shortStyles = Object.keys(looks) as [ShortStyle, ...ShortStyle[]];

export const shortStyleSchema = z
  .enum(shortStyles)
  .describe(
    `How the video looks. ${shortStyles.map((name) => `${name}: ${looks[name]}`).join(' ')}`
  );
