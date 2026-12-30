import type { ShortFixture } from '#tooling/seed/types';

export const sodiumPump: ShortFixture = {
  slug: 'sodium-pump',
  topic: 'How the sodium–potassium pump works',
  style: 'storybook',
  sequence: 'explain_concept',
  language: 'english',
  daysAgo: 6,
  watched: 1,
  scripts: [
    {
      title: 'The pump that never rests',
      scenes: [
        {
          scene: 'big_question',
          say: 'How does a cell push sodium out when there is already more outside?',
          question: 'How do you push sodium uphill?',
          symbol: 'stairs'
        },
        {
          scene: 'definition',
          say: 'With a pump: a protein that spends ATP to move ions against their gradient.',
          term: 'Primary active transport',
          meaning: 'Moving ions against their gradient, powered directly by ATP',
          symbol: 'lightning'
        },
        {
          scene: 'cycle',
          say: 'Every turn of the pump repeats four steps.',
          title: 'One turn of the pump',
          stages: [
            { name: '3 sodium bind inside', say: 'Three sodium ions bind inside.' },
            { name: 'ATP changes its shape', say: 'ATP changes the shape of the pump.' },
            { name: '2 potassium bind outside', say: 'Two potassium ions bind outside.' },
            { name: 'The pump resets', say: 'And the pump resets.' }
          ]
        },
        {
          scene: 'takeaway',
          say: 'Three sodium out, two potassium in, one ATP each time.',
          takeaway: '3 sodium out, 2 potassium in, 1 ATP spent',
          symbol: 'battery'
        }
      ]
    }
  ]
};

export const anaphase: ShortFixture = {
  slug: 'metafase-anafase',
  topic: 'Dalla metafase all’anafase',
  style: 'notebook',
  sequence: 'picture_tour',
  language: 'italian',
  daysAgo: 4,
  pictures: [new URL('../files/mitosis/metaphase.png', import.meta.url)],
  scripts: [
    {
      title: 'Metafase o anafase?',
      scenes: [
        {
          scene: 'full_picture',
          say: 'Due momenti della stessa divisione. Sai distinguerli?',
          picture: 1,
          title: 'Dalla metafase all’anafase'
        },
        {
          scene: 'picture_detail',
          say: 'In metafase i cromosomi sono allineati al centro della cellula.',
          picture: 1,
          x: 26,
          y: 37,
          label: 'Allineati al centro'
        },
        {
          scene: 'picture_detail',
          say: 'In anafase i cromatidi fratelli si separano verso i poli.',
          picture: 1,
          x: 73,
          y: 37,
          label: 'Tirati verso i poli'
        },
        {
          scene: 'quick_quiz',
          say: 'I cromatidi si stanno separando. In quale fase siamo?',
          question: 'I cromatidi si separano: che fase è?',
          options: ['Metafase', 'Anafase', 'Telofase'],
          answer: 2
        }
      ]
    }
  ]
};
