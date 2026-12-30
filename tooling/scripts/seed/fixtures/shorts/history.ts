import type { ShortFixture } from '#tooling/seed/types';

/** Long enough to be split, so the feed has a series. */
export const nineteenthCentury: ShortFixture = {
  slug: 'ottocento',
  topic: 'Le date dell’Ottocento europeo da sapere',
  style: 'chalkboard',
  sequence: 'full_list',
  language: 'italian',
  daysAgo: 2,
  watched: 1,
  scripts: [
    {
      title: 'L’Ottocento in cinque date',
      scenes: [
        {
          scene: 'big_question',
          say: 'Dalle prime macchine tessili al Regno d’Italia: quali date devi ricordare?',
          question: 'Quali date devi ricordare?',
          symbol: 'calendar'
        },
        {
          scene: 'timeline',
          say: 'Seguiamo il filo, dalla fabbrica alla nazione.',
          title: 'Dalla fabbrica alla nazione',
          events: [
            {
              when: '1764',
              what: 'La Spinning Jenny',
              say: 'Nel 1764 la Spinning Jenny cambia la filatura del cotone.'
            },
            {
              when: '1815',
              what: 'Fine del Congresso di Vienna',
              say: 'Nel 1815 si chiude il Congresso di Vienna.'
            },
            {
              when: '1830',
              what: 'Rivoluzioni e costituzioni',
              say: 'Nel 1830 nuove rivoluzioni chiedono costituzioni.'
            },
            {
              when: '1848',
              what: 'La primavera dei popoli',
              say: 'Nel 1848 arriva la primavera dei popoli.'
            },
            {
              when: '1861',
              what: 'Nasce il Regno d’Italia',
              say: 'E nel 1861 nasce il Regno d’Italia.'
            }
          ]
        },
        {
          scene: 'key_points',
          say: 'Intanto la rivoluzione industriale trasforma la vita quotidiana.',
          title: 'Che cosa cambia',
          points: [
            {
              text: 'Il vapore muove le macchine',
              symbol: 'factory',
              say: 'Il carbone alimenta le macchine a vapore.'
            },
            {
              text: 'Le città crescono in fretta',
              symbol: 'buildings',
              say: 'Le città crescono in fretta e si affollano.'
            },
            {
              text: 'I lavoratori si organizzano',
              symbol: 'users-three',
              say: 'E i lavoratori cominciano a organizzarsi.'
            }
          ]
        },
        {
          scene: 'quick_quiz',
          say: 'In quale anno scoppia la primavera dei popoli?',
          question: 'Quando scoppia la primavera dei popoli?',
          options: ['1815', '1830', '1848', '1861'],
          answer: 3
        }
      ]
    }
  ]
};
