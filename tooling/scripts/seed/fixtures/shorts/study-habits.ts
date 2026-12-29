import type { ShortFixture } from '#tooling/seed/types';

export const spacedPractice: ShortFixture = {
  slug: 'spaced-practice',
  topic: 'How to remember what you study',
  style: 'bold',
  sequence: 'exam_drill',
  language: 'english',
  daysAgo: 0,
  scripts: [
    {
      title: 'Stop rereading, start recalling',
      scenes: [
        {
          scene: 'bold_claim',
          say: 'Rereading feels useful. Recalling is what works.',
          claim: 'Close the book and recall'
        },
        {
          scene: 'vocabulary',
          say: 'Two ideas do most of the work.',
          title: 'Two habits',
          words: [
            {
              word: 'Retrieval',
              meaning: 'Answer before you look',
              say: 'Retrieval: answer before you look.'
            },
            {
              word: 'Spacing',
              meaning: 'Come back after a gap',
              say: 'Spacing: come back after a gap.'
            }
          ]
        },
        {
          scene: 'quick_quiz',
          say: 'You have three hours for one topic. What is the best plan?',
          question: 'Three hours for one topic: best plan?',
          options: ['All of it tonight', 'One hour on three days', 'Reread it three times'],
          answer: 2
        },
        {
          scene: 'memory_trick',
          say: 'Remember it as A, B, C.',
          phrase: 'ABC',
          letters: [
            { letter: 'A', stands_for: 'Ask yourself' },
            { letter: 'B', stands_for: 'Break, then return' },
            { letter: 'C', stands_for: 'Check the answer' }
          ]
        }
      ]
    }
  ]
};
