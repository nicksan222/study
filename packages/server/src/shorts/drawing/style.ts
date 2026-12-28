import * as z from 'zod';

import type { Technique } from './ink.ts';

/** The lettering families, registered by each renderer from the bundled font files. */
export const shortFonts = {
  'Study Sans': 'Inter-SemiBold',
  'Study Poster': 'Anton-Regular',
  'Study Grotesque': 'BricolageGrotesque-ExtraBold',
  'Study Serif': 'YoungSerif-Regular',
  'Study Chalk': 'CaveatBrush-Regular',
  'Study Marker': 'Excalifont-Regular',
  'Study Pen': 'PatrickHand-Regular',
  'Study Drafting': 'ChakraPetch-SemiBold',
  'Study Code': 'JetBrainsMono-SemiBold'
} as const;

export type FontFamily = keyof typeof shortFonts;

/** The colours of one scene. A style has several, so scenes that follow each other differ. */
export interface Ground {
  readonly sky: readonly [top: string, bottom: string];
  /** Lettering and lines drawn straight on the background. */
  readonly ink: string;
  readonly accent: string;
  /** Layers in front of the background, far to near. */
  readonly land?: readonly [string, string, string];
}

export interface Style {
  readonly use: string;
  /** How shapes are made: cut from paper, chalked, printed flat, inked by hand or drafted. */
  readonly technique: Technique;
  readonly grounds: readonly [Ground, ...Ground[]];
  /** Colours that tell things apart. */
  readonly tints: readonly [string, string, string, string];
  /** What titles are set in, and how large they may get. */
  readonly display: {
    readonly family: FontFamily;
    readonly largest: number;
    readonly leading: number;
  };
  readonly body: FontFamily;
  readonly align: 'left' | 'center';
  /** Lettering placed on a filled shape, whichever of the two reads better. */
  readonly on: readonly [dark: string, light: string];
  /** The surface things are written on. */
  readonly sheet: string;
  readonly corner: number;
  readonly caption: { readonly text: string; readonly spoken: string; readonly plate: string };
}

export const styles = {
  storybook: {
    use: 'cut-paper landscapes; for stories, history, nature and anything with people in it.',
    technique: 'paper',
    grounds: [
      {
        sky: ['#a9dcd9', '#e9f2cf'],
        ink: '#12343b',
        accent: '#c2361f',
        land: ['#8cc7a5', '#4d9a7f', '#23665e']
      },
      {
        sky: ['#ffcf8b', '#ff9e80'],
        ink: '#43162f',
        accent: '#8d1a45',
        land: ['#e8707a', '#a8446f', '#5d2a5c']
      },
      {
        sky: ['#1c2a5a', '#5a5f9e'],
        ink: '#fff4d6',
        accent: '#ffc64b',
        land: ['#46518f', '#2c3a70', '#16214a']
      }
    ],
    tints: ['#e2502f', '#f0b233', '#1f7f9c', '#7a4f9e'],
    display: { family: 'Study Serif', largest: 98, leading: 1.12 },
    body: 'Study Serif',
    align: 'center',
    on: ['#1d2433', '#fffaf0'],
    sheet: '#fffaf0',
    corner: 26,
    caption: { text: '#fffaf0', spoken: '#ffc64b', plate: '#101a33e8' }
  },
  chalkboard: {
    use: 'coloured chalk on a slate; for lessons, maths and reasoning step by step.',
    technique: 'chalk',
    grounds: [{ sky: ['#2b3a36', '#1d2926'], ink: '#f6f3e6', accent: '#ffe07a' }],
    tints: ['#ff9db0', '#8ed2ff', '#ace89c', '#ffbf86'],
    display: { family: 'Study Chalk', largest: 128, leading: 0.98 },
    body: 'Study Chalk',
    align: 'left',
    on: ['#1d2926', '#f6f3e6'],
    sheet: '#f6f3e6',
    corner: 14,
    caption: { text: '#f6f3e6', spoken: '#ffe07a', plate: '#0f1715e0' }
  },
  bold: {
    use: 'loud poster type on flat colour; for facts, myths, numbers and quick revision.',
    technique: 'flat',
    grounds: [
      { sky: ['#2036f5', '#2036f5'], ink: '#ffffff', accent: '#ffd91a' },
      { sky: ['#ffd91a', '#ffd91a'], ink: '#17130a', accent: '#2036f5' },
      { sky: ['#ff5a3c', '#ff5a3c'], ink: '#1d0710', accent: '#fff3e2' },
      { sky: ['#0b7a5b', '#0b7a5b'], ink: '#ffffff', accent: '#ffb8dc' }
    ],
    tints: ['#ff8fc7', '#ffd91a', '#2036f5', '#0b7a5b'],
    display: { family: 'Study Poster', largest: 190, leading: 1.1 },
    body: 'Study Grotesque',
    align: 'left',
    on: ['#17130a', '#ffffff'],
    sheet: '#ffffff',
    corner: 0,
    caption: { text: '#ffffff', spoken: '#ffd91a', plate: '#17130a' }
  },
  notebook: {
    use: 'pen and highlighter on a ruled page; for definitions, vocabulary and summaries.',
    technique: 'pen',
    grounds: [{ sky: ['#fefefb', '#f8f9f6'], ink: '#1c2f7c', accent: '#d9224f' }],
    tints: ['#ffef5c', '#93e8bd', '#ffb3d4', '#a5d5ff'],
    display: { family: 'Study Marker', largest: 104, leading: 1.12 },
    body: 'Study Pen',
    align: 'left',
    on: ['#1c2f7c', '#ffffff'],
    sheet: '#ffffff',
    corner: 10,
    caption: { text: '#ffffff', spoken: '#ffef5c', plate: '#1c2f7c' }
  },
  blueprint: {
    use: 'a technical drawing; for engineering, computing, anatomy and how things are built.',
    technique: 'draft',
    grounds: [
      { sky: ['#1557b0', '#0e3f87'], ink: '#f2f8ff', accent: '#ffd257' },
      { sky: ['#0e3f87', '#0a2f69'], ink: '#f2f8ff', accent: '#ffd257' }
    ],
    tints: ['#7cc4ff', '#ffd257', '#ff9e80', '#80e6c5'],
    display: { family: 'Study Drafting', largest: 100, leading: 1.08 },
    body: 'Study Drafting',
    align: 'left',
    on: ['#0a2f69', '#f2f8ff'],
    sheet: '#f2f8ff',
    corner: 0,
    caption: { text: '#f2f8ff', spoken: '#ffd257', plate: '#06204be6' }
  }
} as const satisfies Record<string, Style>;

export type ShortStyle = keyof typeof styles;

export const shortStyles = Object.keys(styles) as [ShortStyle, ...ShortStyle[]];

export const shortStyleSchema = z
  .enum(shortStyles)
  .describe(
    `How the video looks. ${shortStyles.map((name) => `${name}: ${styles[name].use}`).join(' ')}`
  );
