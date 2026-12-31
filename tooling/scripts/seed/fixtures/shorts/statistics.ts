import type { ShortFixture } from '#tooling/seed/types';

export const pValueMyth: ShortFixture = {
  slug: 'p-value-myth',
  topic: 'What a p-value does not tell you',
  style: 'bold',
  sequence: 'bust_myth',
  language: 'english',
  daysAgo: 5,
  watched: 1,
  scripts: [
    {
      title: 'What p = 0.03 really says',
      scenes: [
        {
          scene: 'common_myth',
          say: 'A p-value of 0.03 does not mean the null is 3% likely.',
          myth: 'p = 0.03: the null is 3% likely',
          truth: 'It is worked out as if the null were true'
        },
        {
          scene: 'puzzled_student',
          say: 'So what is it a probability of?',
          thought: 'Then what is the 3% about?'
        },
        {
          scene: 'percentage',
          say: 'If the null were true, data this extreme would turn up 3% of the time.',
          percent: 3,
          what: 'of samples look this extreme when the null is true'
        },
        {
          scene: 'takeaway',
          say: 'It describes the data under the null, never the null itself.',
          takeaway: 'A p-value is about the data, not the hypothesis',
          symbol: 'scales'
        }
      ]
    }
  ]
};

/** One of its two scripts could not be drawn, so the feed offers to try that short again. */
export const errorTypes: ShortFixture = {
  slug: 'error-types',
  topic: 'Type I and Type II errors',
  style: 'blueprint',
  sequence: 'compare_two',
  language: 'english',
  daysAgo: 3,
  scripts: [
    {
      title: 'False alarm or missed signal?',
      scenes: [
        {
          scene: 'bold_claim',
          say: 'A test can be wrong in two opposite ways.',
          claim: 'A test can be wrong in two ways'
        },
        {
          scene: 'side_by_side',
          say: 'One sees too much, the other too little.',
          left: 'Type I',
          right: 'Type II',
          points: [
            {
              left: 'Rejects a true null',
              right: 'Keeps a false null',
              say: 'Type one rejects a true null. Type two keeps a false one.'
            },
            {
              left: 'A false alarm',
              right: 'A missed effect',
              say: 'A false alarm, or a missed effect.'
            }
          ]
        },
        {
          scene: 'quick_quiz',
          say: 'A drug works, but the trial finds nothing. Which error is it?',
          question: 'The drug works, the trial finds nothing. Which error?',
          options: ['Type I', 'Type II'],
          answer: 2
        }
      ]
    },
    {
      title: 'Why more tests mean more false alarms',
      failed: 'internal',
      scenes: [
        {
          scene: 'surprising_number',
          say: 'Run twenty tests at the 5% level, and expect one false alarm.',
          number: '1 in 20',
          meaning: 'tests of a true null reject it at the 5% level',
          symbol: 'bell'
        },
        {
          scene: 'takeaway',
          say: 'Decide what to test before you look at the data.',
          takeaway: 'Choose your tests before you see the data',
          symbol: 'target'
        }
      ]
    }
  ]
};
