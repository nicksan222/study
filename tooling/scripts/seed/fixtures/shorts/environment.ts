import type { ShortFixture } from '#tooling/seed/types';

export const carbonJourney: ShortFixture = {
  slug: 'carbon-journey',
  topic: 'The journey of a carbon atom',
  style: 'storybook',
  sequence: 'character_story',
  language: 'english',
  daysAgo: 1,
  scripts: [
    {
      title: 'A carbon atom goes travelling',
      scenes: [
        {
          scene: 'storyteller',
          say: 'One morning, a carbon atom was drifting high above a forest.',
          place: 'Above a forest',
          event: 'A carbon atom drifts by in the air',
          symbol: 'tree-evergreen'
        },
        {
          scene: 'dialogue',
          say: 'Then a leaf called out to it.',
          lines: [
            { speaker: 'first', text: 'Come in! I am making sugar' },
            { speaker: 'second', text: 'Will I be stuck here for good?' },
            { speaker: 'first', text: 'Only until something breathes you out' }
          ]
        },
        {
          scene: 'cause_effect',
          say: 'Photosynthesis takes carbon in. Respiration and decay send it back.',
          cause: 'Photosynthesis stores carbon',
          effect: 'Respiration returns it to the air',
          cause_symbol: 'leaf',
          effect_symbol: 'wind'
        },
        {
          scene: 'takeaway',
          say: 'A forest is a stock. The breathing in and out is the flux.',
          takeaway: 'Reservoirs hold carbon, fluxes move it',
          symbol: 'recycle'
        }
      ]
    }
  ]
};

/** Asked for, but nothing could be written: the page offers to ask again. */
export const unwritten: ShortFixture = {
  slug: 'survey-uncertainty',
  topic: 'How sure can a carbon survey be?',
  style: 'chalkboard',
  language: 'english',
  daysAgo: 0,
  failed: 'rate_limited',
  scripts: []
};
