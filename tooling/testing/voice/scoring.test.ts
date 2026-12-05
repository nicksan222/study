import { test } from 'vite-plus/test';

import { normalize } from './scoring.ts';

test('voice scoring treats canonically equivalent words alike', ({ expect }) => {
  const composed = 'Des régions peuplées, inhabitées ou à découvrir.';

  expect(normalize(composed)).toEqual([
    'des',
    'régions',
    'peuplées',
    'inhabitées',
    'ou',
    'à',
    'découvrir'
  ]);
  expect(normalize(composed.normalize('NFD'))).toEqual(normalize(composed));
});

test('voice scoring preserves words with typographic apostrophes', ({ expect }) => {
  expect(normalize('C’est aujourd’hui.')).toEqual(["c'est", "aujourd'hui"]);
});
