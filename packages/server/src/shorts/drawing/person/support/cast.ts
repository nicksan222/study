import type { Hair } from './hair.ts';

export interface Look {
  readonly skin: string;
  /** The colour of the eyes and mouth, when the usual one is hard to see on this skin. */
  readonly features?: string;
  readonly hair: Hair;
  readonly colour: string;
  readonly glasses?: boolean;
  /** Which of the style's colours they wear. */
  readonly tint: number;
}

/** The people who appear. Scenes with two take two who differ, and later scenes bring others. */
export const cast: readonly [Look, ...Look[]] = [
  { skin: '#8d5a3b', hair: 'curls', colour: '#241a1e', tint: 1 },
  { skin: '#f0c19c', hair: 'bun', colour: '#a3482a', glasses: true, tint: 2 },
  { skin: '#c98d62', hair: 'short', colour: '#2b2430', tint: 0 },
  { skin: '#f3cfb1', hair: 'bob', colour: '#e0b04c', tint: 3 },
  { skin: '#6b4230', features: '#1b0f0b', hair: 'bald', colour: '#241a1e', glasses: true, tint: 0 },
  { skin: '#deac82', hair: 'scarf', colour: '#c2477a', tint: 2 }
];
