import type { ShortFixture } from '#tooling/seed/types';

/** Made without the narrator, as on a computer where the voice is not installed. */
export const transactions: ShortFixture = {
  slug: 'transactions',
  topic: 'Why a transfer needs a transaction',
  style: 'blueprint',
  sequence: 'step_by_step',
  language: 'english',
  daysAgo: 1,
  silent: true,
  scripts: [
    {
      title: 'All of it, or none of it',
      scenes: [
        {
          scene: 'big_question',
          say: 'The money left one account and never reached the other. Now what?',
          question: 'What if a transfer stops halfway?',
          symbol: 'coins'
        },
        {
          scene: 'code',
          say: 'Put both writes inside one transaction.',
          title: 'Both writes, one transaction',
          lines: ['transaction(() => {', '  debit(from, amount);', '  credit(to, amount);', '});'],
          highlight: 1
        },
        {
          scene: 'decision',
          say: 'Did both of them succeed?',
          question: 'Did both writes succeed?',
          options: [
            { answer: 'Yes', result: 'Commit: both are kept' },
            { answer: 'No', result: 'Roll back: neither happened' }
          ]
        },
        {
          scene: 'takeaway',
          say: 'That is atomicity: all of it, or none of it.',
          takeaway: 'Atomic means all or nothing',
          symbol: 'atom'
        }
      ]
    }
  ]
};
