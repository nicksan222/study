import type { ShortStyle } from '../../entities/short-style.entity.ts';
import { ChalkTechnique } from '../strategies/chalk.strategy.ts';
import { DraftTechnique } from '../strategies/draft.strategy.ts';
import { FlatTechnique } from '../strategies/flat.strategy.ts';
import { PaperTechnique } from '../strategies/paper.strategy.ts';
import { PenTechnique } from '../strategies/pen.strategy.ts';
import type { Technique } from '../strategies/technique.strategy.ts';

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
  /** A dark sky with stars and a moon. */
  readonly night?: true;
}

export interface Style {
  /** How shapes are made, and everything that follows from it. */
  readonly technique: Technique;
  readonly grounds: readonly [Ground, ...Ground[]];
  /** Colours that tell things apart. */
  readonly tints: readonly [string, string, string, string, string, string];
  /** What titles are set in, and how large they may get. */
  readonly display: {
    readonly family: FontFamily;
    readonly largest: number;
    readonly leading: number;
  };
  /** What everything else is set in. Hand lettering looks smaller than print, so it is scaled up. */
  readonly body: { readonly family: FontFamily; readonly scale: number };
  readonly align: 'left' | 'center';
  /** Lettering placed on a filled shape, whichever of the two reads better. */
  readonly on: readonly [dark: string, light: string];
  /** The surface things are written on. */
  readonly sheet: string;
  readonly corner: number;
  /** What is being said, on a plate with corners of its own. */
  readonly caption: {
    readonly family: FontFamily;
    readonly text: string;
    readonly spoken: string;
    readonly plate: string;
    readonly corner: number;
  };
}

export const styles = {
  storybook: {
    technique: new PaperTechnique(),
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
        land: ['#46518f', '#2c3a70', '#16214a'],
        night: true
      }
    ],
    tints: ['#c9432a', '#f0b233', '#1f7793', '#7a4f9e', '#3f7d45', '#e58aa6'],
    display: { family: 'Study Serif', largest: 98, leading: 1.12 },
    body: { family: 'Study Serif', scale: 1 },
    align: 'center',
    on: ['#1d2433', '#fffaf0'],
    sheet: '#fffaf0',
    corner: 26,
    caption: {
      family: 'Study Grotesque',
      text: '#fffaf0',
      spoken: '#ffc64b',
      plate: '#101a33e8',
      corner: 46
    }
  },
  chalkboard: {
    technique: new ChalkTechnique(),
    grounds: [{ sky: ['#2b3a36', '#1d2926'], ink: '#f6f3e6', accent: '#ffe07a' }],
    tints: ['#ff9db0', '#8ed2ff', '#ace89c', '#ffbf86', '#cdb4ff', '#fff0a3'],
    display: { family: 'Study Chalk', largest: 128, leading: 0.98 },
    body: { family: 'Study Chalk', scale: 1.22 },
    align: 'left',
    on: ['#1d2926', '#f6f3e6'],
    sheet: '#f6f3e6',
    corner: 14,
    caption: {
      family: 'Study Grotesque',
      text: '#f6f3e6',
      spoken: '#ffe07a',
      plate: '#0f1715e0',
      corner: 14
    }
  },
  bold: {
    technique: new FlatTechnique(),
    grounds: [
      { sky: ['#2036f5', '#2036f5'], ink: '#ffffff', accent: '#ffd91a' },
      { sky: ['#ffd91a', '#ffd91a'], ink: '#17130a', accent: '#2036f5' },
      { sky: ['#ff5a3c', '#ff5a3c'], ink: '#1d0710', accent: '#fff3e2' },
      { sky: ['#0b7a5b', '#0b7a5b'], ink: '#ffffff', accent: '#ffb8dc' }
    ],
    tints: ['#ff8fc7', '#ffd91a', '#2036f5', '#0b7a5b', '#ff5a3c', '#a6ecff'],
    display: { family: 'Study Poster', largest: 190, leading: 1.1 },
    body: { family: 'Study Grotesque', scale: 1 },
    align: 'left',
    on: ['#17130a', '#ffffff'],
    sheet: '#ffffff',
    corner: 0,
    caption: {
      family: 'Study Grotesque',
      text: '#ffffff',
      spoken: '#ffd91a',
      plate: '#17130a',
      corner: 0
    }
  },
  notebook: {
    technique: new PenTechnique(),
    grounds: [{ sky: ['#fefefb', '#f8f9f6'], ink: '#1c2f7c', accent: '#d9224f' }],
    tints: ['#ffef5c', '#93e8bd', '#ffb3d4', '#a5d5ff', '#ffcf99', '#d6c4ff'],
    display: { family: 'Study Marker', largest: 104, leading: 1.12 },
    body: { family: 'Study Pen', scale: 1.22 },
    align: 'left',
    on: ['#1c2f7c', '#ffffff'],
    sheet: '#ffffff',
    corner: 10,
    caption: {
      family: 'Study Grotesque',
      text: '#ffffff',
      spoken: '#ffef5c',
      plate: '#1c2f7c',
      corner: 10
    }
  },
  blueprint: {
    technique: new DraftTechnique(),
    grounds: [
      { sky: ['#1557b0', '#0e3f87'], ink: '#f2f8ff', accent: '#ffd257' },
      { sky: ['#0e3f87', '#0a2f69'], ink: '#f2f8ff', accent: '#ffd257' }
    ],
    tints: ['#7cc4ff', '#ffd257', '#ff9e80', '#80e6c5', '#d3bcff', '#ffb0d4'],
    display: { family: 'Study Drafting', largest: 100, leading: 1.08 },
    body: { family: 'Study Drafting', scale: 0.96 },
    align: 'left',
    on: ['#0a2f69', '#f2f8ff'],
    sheet: '#f2f8ff',
    corner: 0,
    caption: {
      family: 'Study Drafting',
      text: '#f2f8ff',
      spoken: '#ffd257',
      plate: '#06204be6',
      corner: 0
    }
  }
} as const satisfies Record<ShortStyle, Style>;
