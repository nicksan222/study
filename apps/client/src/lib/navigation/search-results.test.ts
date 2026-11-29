import { test } from '@study/testing';

import { searchExcerpt } from './search-results';

test.unit.stable.for([
  [
    'Glycolysis splits one glucose into two pyruvate in the cytoplasm. It does not need oxygen.',
    'pyruvate',
    { before: '…glucose into two ', match: 'pyruvate', after: ' in the…' }
  ],
  [
    'Then each pyruvate enters the cell',
    'PYRUVATE',
    { before: 'Then each ', match: 'pyruvate', after: ' enters the cell' }
  ],
  [
    'Then each pyruvate enters the mitochondrion',
    'pyruvate',
    { before: 'Then each ', match: 'pyruvate', after: ' enters the…' }
  ],
  [
    'A note on the Krebs cycle',
    'missing krebs',
    { before: 'A note on the ', match: 'Krebs', after: ' cycle' }
  ],
  ['Nothing to see', 'pyruvate', { before: '', match: '', after: 'Nothing to see' }]
] as const)('keeps the first match of %j in view', ([text, query, expected], { expect }) => {
  expect(searchExcerpt(text, query)).toStrictEqual(expected);
});
