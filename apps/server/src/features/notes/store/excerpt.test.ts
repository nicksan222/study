import { test } from '@study/testing';

import { noteExcerpt } from './excerpt.ts';

test.unit.stable.for([
  {
    markdown: 'Km is the substrate level at half of Vmax.',
    excerpt: 'Km is the substrate level at half of Vmax.'
  },
  {
    markdown: '# Respiration\n\n## Stages\n\nHappens in the *cytoplasm*.',
    excerpt: 'Happens in the cytoplasm.'
  },
  {
    markdown: '| Stage | ATP |\n| --- | --- |\n\n> - [x] `Pyruvate` enters the [matrix](x).',
    excerpt: 'Pyruvate enters the matrix.'
  },
  { markdown: '```\ncode\n```\n---\n1. **First**   step', excerpt: 'First step' },
  { markdown: '# Only a heading\n\n  \n', excerpt: null }
])('note excerpts read the first prose line: $excerpt', ({ markdown, excerpt }, { expect }) => {
  expect(noteExcerpt(markdown)).toBe(excerpt);
});
