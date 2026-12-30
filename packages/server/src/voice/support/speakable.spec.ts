import { expect, it } from 'vite-plus/test';

import { speakable } from './speakable.ts';

it.each([
  ['en', 'Water boils at 100 °C.', 'Water boils at 100 °C.'],
  ['it', "L’acqua c'è: perché no?", "L’acqua c'è: perché no?"],
  ['en', 'C++ and rock & roll cost €5', 'C plus plus and rock & roll cost €5'],
  ['en', 'E = mc²', 'E equals mc squared'],
  ['it', 'E = mc²', 'E uguale a mc al quadrato'],
  ['en', 'x ≤ 3', 'x less than or equal to 3'],
  ['it', '√9 × 2', 'radice quadrata di 9 per 2'],
  ['en', 'Glucose → energy.', 'Glucose to energy.'],
  ['en', 'Δt and π', 'delta t and pi'],
  ['it', 'ξ', 'csi'],
  ['en', 'H₂O', 'H2O'],
  ['en', '漢字: Chinese characters', 'Chinese characters'],
  ['en', 'The word λόγος (logos)', 'The word (logos)'],
  ['en', 'Peace (мир) now', 'Peace now'],
  ['en', 'co\u00adoperate', 'cooperate']
] as const)('in %s, "%s" is read as "%s"', (language, text, spoken) => {
  expect(speakable(text, language)).toBe(spoken);
});

it.each(['漢字。', 'мир', '🎉', '…', '?!', ''])('nothing in "%s" can be read', (text) => {
  expect(speakable(text, 'en')).toBe('');
});
