import { createChat } from '../harnesses/index.ts';
import type { SeedHarness } from '../harnesses/index.ts';

/** Conversations that belong to no notebook, the way a student asks between subjects. */
export function createGeneralChats(seed: SeedHarness) {
  createChat(seed, {
    title: 'Planning a three-exam week',
    daysAgo: 6,
    exchanges: [
      [
        'I have five subjects and about 12 hours of study time this week. How should I split it without just doing the one I like?',
        [
          'Give each subject a fixed minimum first, then spend what is left where a short self-test says you are weakest.',
          '',
          '| Block | Hours | What it is for |',
          '| --- | --- | --- |',
          '| Minimum, 5 subjects × 1 h | 5 | Flashcards and one retrieval question each |',
          '| Two weakest subjects × 2 h | 4 | Worked problems without notes |',
          '| Nearest exam | 2 | One timed section |',
          '| Buffer | 1 | Whatever slipped |',
          '',
          'Put the two weakest subjects in your best hours, not at the end of the day. Decide which they are by a closed-book test, because the subject that *feels* familiar is often the one you have only reread.'
        ].join('\n')
      ],
      [
        'Is one hour on a subject even worth it? It takes me 15 minutes to get going.',
        [
          'Yes, if the first task is already decided. Most of those 15 minutes go on choosing what to do.',
          '',
          '1. End each session by writing the next question at the top of your notes.',
          '2. Start the next one by answering it from memory, before opening anything.',
          '3. Check, correct in another colour, and only then read.',
          '',
          'That gives you about 50 useful minutes. For multi-step problems, pair two slots instead: a regression output or a tree traversal is hard to pick up halfway.'
        ].join('\n')
      ],
      [
        'And if I miss a day?',
        'Use the buffer hour once, then drop the lowest-value block instead of moving everything forward. Keep the due flashcards even on a bad day: ten minutes protects work you have already done, while a new chapter can wait until tomorrow.'
      ]
    ]
  });

  createChat(seed, {
    title: 'Why do I forget cards I rated easy?',
    daysAgo: 3,
    exchanges: [
      [
        'I keep rating flashcards "easy" and then getting them wrong two weeks later. What am I doing wrong?',
        [
          'Usually the rating measures how familiar the answer *looked*, not whether you produced it. Seeing the back of the card makes almost anything feel obvious.',
          '',
          '- **Say or write the answer before you turn the card.** No answer means *again*, even if you recognise it immediately.',
          '- **Keep "easy" for instant and complete answers.** If you hesitated, it was *good* or *hard*.',
          '- **Check that the card asks for one thing.** On "describe the electron transport chain" you can recall half and still feel right.',
          '',
          'An "easy" rating also pushes the next review further away, so an optimistic one costs you twice.'
        ].join('\n')
      ],
      [
        'Can you show me how to split that electron transport chain card?',
        [
          'Here is one way, with one fact or one reason per card:',
          '',
          '| Front | Back |',
          '| --- | --- |',
          '| Which carriers deliver electrons to the chain? | NADH to complex I, FADH₂ to complex II |',
          '| Which complexes pump protons? | I, III and IV |',
          '| Why does FADH₂ yield less ATP than NADH? | Its electrons enter after complex I, so fewer protons are pumped |',
          '| What is the final electron acceptor? | Oxygen, reduced to water |',
          '',
          'Keep one open question, such as "What happens to oxygen consumption if ATP synthase is blocked?", for a quiz. It needs the whole mechanism, so it works badly as a card.'
        ].join('\n')
      ]
    ]
  });

  createChat(seed, {
    title: 'Correlation or causation in my report?',
    daysAgo: 1,
    exchanges: [
      [
        'My supervisor circled this sentence: "Longer study hours increased exam scores (r = 0.62)." What is the problem?',
        [
          'The verb. A correlation says that the two vary together; "increased" says that one produced the other.',
          '',
          'Three things could give the same $r$:',
          '',
          '1. studying longer does raise scores;',
          '2. a third factor, such as prior attainment or motivation, raises both;',
          '3. students who are doing well choose to study more.',
          '',
          'Your data cannot separate these unless hours were assigned at random. A safer version is: *"Students who reported longer study hours tended to score higher (r = 0.62)."*'
        ].join('\n')
      ],
      [
        'Can I at least say that hours explain 62% of the variation?',
        [
          'No. The share of variance is $r^2$, not $r$:',
          '',
          '$$',
          'r^2 = 0.62^2 \\approx 0.38',
          '$$',
          '',
          'So a straight line on study hours accounts for about 38% of the variance in scores **in this sample**. "Accounts for" is a statement about the fit, and it still does not make the relationship causal. Give the sample size and a confidence interval next to it as well.'
        ].join('\n')
      ]
    ]
  });
}
