import { test } from '@study/testing';
import { Schema } from 'effect';

import { quizAnswerSchema } from '../learning/schemas.ts';
import { materialQuestionInputSchema } from './schemas.ts';

const fillBlank = {
  kind: 'fill_blank' as const,
  prompt: 'The powerhouse of the cell is the ____.',
  referenceAnswer: 'mitochondrion',
  explanation: 'Mitochondria produce ATP.'
};

const trueFalse = {
  kind: 'true_false' as const,
  prompt: 'ATP carries energy.',
  explanation: 'ATP is an energy carrier.',
  isTrue: true
};

const matching = {
  kind: 'matching' as const,
  prompt: 'Match each cell component to its function.',
  explanation: 'Each component has a distinct function [1].',
  pairs: [
    { term: 'Nucleus', definition: 'Stores DNA' },
    { term: 'Ribosome', definition: 'Builds proteins' },
    { term: 'Mitochondrion', definition: 'Produces ATP' }
  ]
};

const ordering = {
  kind: 'ordering' as const,
  prompt: 'Order the stages of the water cycle.',
  explanation: 'Water evaporates, condenses, then precipitates. [1]',
  items: [{ text: 'Evaporation' }, { text: 'Condensation' }, { text: 'Precipitation' }]
};

test.unit.stable.for([
  {
    rule: 'fill-in-the-blank questions require exactly one blank and a reference answer',
    valid: [fillBlank, { ...fillBlank, prompt: 'The keyword defining my_function is ____.' }],
    invalid: [
      ...['No blank here.', '____ and ____', '_____', '___'].map((prompt) => ({
        ...fillBlank,
        prompt
      })),
      { ...fillBlank, referenceAnswer: ' ' }
    ]
  },
  {
    rule: 'true or false content requires a boolean truth value',
    valid: [trueFalse],
    invalid: [
      { ...trueFalse, isTrue: 'true' },
      {
        kind: trueFalse.kind,
        prompt: trueFalse.prompt,
        explanation: trueFalse.explanation,
        choices: [{ text: 'Maybe', isCorrect: true }]
      }
    ]
  },
  {
    rule: 'matching requires distinct nonempty terms and definitions and at least two pairs',
    valid: [matching],
    invalid: [
      [],
      matching.pairs.slice(0, 1),
      [matching.pairs[0], matching.pairs[0]],
      [{ term: ' ', definition: 'A' }, matching.pairs[1]],
      [{ term: 'A', definition: ' ' }, matching.pairs[1]],
      [matching.pairs[0], { term: ' nucleus ', definition: 'Other' }],
      [matching.pairs[0], { term: 'Other', definition: ' stores DNA ' }]
    ].map((pairs) => ({ ...matching, pairs }))
  },
  {
    rule: 'ordering requires distinct nonempty steps in canonical order',
    valid: [ordering],
    invalid: [
      [],
      [{ text: 'One' }],
      [{ text: 'Same' }, { text: 'Same' }],
      [{ text: ' ' }, { text: 'Two' }]
    ].map((items) => ({ ...ordering, items }))
  }
])('$rule', ({ valid, invalid }, { assert: assertions }) => {
  const assert: test.Assert = assertions;
  const decode = Schema.decodeUnknownSync(materialQuestionInputSchema);

  for (const question of valid) assert.deepEqual(decode(question), question);

  for (const question of invalid) assert.throws(() => decode(question));
});

test.unit.stable(
  'ordering answers use unique positive branded item IDs',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const decode = Schema.decodeUnknownSync(quizAnswerSchema);
    const answer = decode({ type: 'ordering', itemIds: [3n, 1n, 2n] });

    assert.ok(answer.type === 'ordering');
    assert.deepEqual(answer.itemIds.map(String), ['3', '1', '2']);

    for (const itemIds of [[], [1n, 1n], [0n, 2n], [-1n, 2n]])
      assert.throws(() => decode({ type: 'ordering', itemIds }));
  }
);
