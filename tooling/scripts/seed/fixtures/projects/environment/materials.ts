import {
  choice,
  fillBlank,
  matching,
  multipleChoice,
  openQuestion,
  ordering,
  trueFalse
} from '#tooling/seed/builders/quiz';
import { createFlashcards, createQuiz } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createEnvironmentMaterials(project: ProjectHarness) {
  const cards = createFlashcards(
    project,
    'Environmental Science — key concepts',
    [
      [
        'What is a carbon stock?',
        'An amount of carbon stored within a defined reservoir at a specified time.'
      ],
      ['What is a carbon flux?', 'A transfer of carbon per unit time between defined reservoirs.'],
      [
        'Why standardise survey effort?',
        'Detection depends on time, area and method; unequal effort can distort comparisons of observed richness.'
      ],
      [
        'Does no observation establish absence?',
        'No. Imperfect detection means a species can be present without being observed.'
      ],
      [
        'GPP, NPP and NEP: what does each one subtract?',
        'GPP subtracts nothing. NPP subtracts plant respiration. NEP subtracts the respiration of the whole ecosystem.'
      ],
      [
        'What is albedo?',
        'The fraction of incoming solar radiation that is reflected. In the teaching budget it is 100/340, about 0.29.'
      ],
      [
        'Why is the Earth’s surface warmer than its effective temperature?',
        'The atmosphere absorbs thermal radiation from the surface and emits part of it back down.'
      ],
      [
        'Which three efficiencies limit energy transfer between trophic levels?',
        'The share eaten, the share assimilated and the share of assimilated energy that becomes new biomass.'
      ],
      [
        'At what size does a logistic population grow fastest?',
        'At N = K/2. Growth per individual is highest when N is close to zero.'
      ],
      [
        'What are the terms of a catchment water balance?',
        'P = Q + ET + ΔS: precipitation equals streamflow, evapotranspiration and the change in storage.'
      ],
      [
        'How does secondary succession differ from primary succession?',
        'Soil, and often seeds and roots, survive the disturbance, so recovery usually starts faster.'
      ],
      [
        'Resistance or resilience: which one describes recovery?',
        'Resilience. Resistance describes how little a system changes when it is disturbed.'
      ],
      [
        'What is the difference between richness and evenness?',
        'Richness is the number of species. Evenness describes how equally individuals are shared among them.'
      ],
      [
        'Can a pyramid of energy be inverted?',
        'No. It shows a flux, and energy is lost at every transfer. Pyramids of biomass or numbers can be inverted.'
      ]
    ],
    [
      {
        daysAgo: 13,
        ratings: ['good', 'hard', 'good', 'good', 'again', 'good']
      },
      {
        daysAgo: 9,
        ratings: ['good', 'good', 'good', 'easy', 'hard', 'good', 'again', 'hard', 'again']
      },
      {
        daysAgo: 5,
        ratings: [
          'easy',
          'good',
          'good',
          'good',
          'good',
          'easy',
          'good',
          'good',
          'hard',
          'good',
          'good',
          'again'
        ]
      },
      {
        daysAgo: 2,
        ratings: [
          'good',
          'good',
          'easy',
          'good',
          'hard',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'hard',
          'good'
        ]
      }
    ]
  );
  const quiz = createQuiz(
    project,
    'Environmental Science — practice',
    [
      choice(
        'Which quantity is a flux?',
        'Carbon transferred per year',
        [
          'Carbon stored at one instant',
          'The mass of carbon in a soil layer',
          'The concentration of CO₂ in a sample of air'
        ],
        'A flux measures a transfer per unit time.'
      ),
      choice(
        'Which comparison is most interpretable?',
        'Plots surveyed with comparable effort and methods',
        [
          'A ten-minute survey compared directly with a week-long survey',
          'Plots of different sizes, compared by total species',
          'Counts made with a different method in each habitat'
        ],
        'Comparable observation effort helps separate ecological variation from differences in detection.'
      ),
      multipleChoice(
        'Each meadow plot was searched for 20 minutes: 14 species were observed in plot A and 17 in plot B. Which statements do the data support?',
        [
          'The mean observed richness is 15.5 species per plot',
          'At least 17 species were observed in the two plots together'
        ],
        [
          'Exactly 31 species were observed in the two plots together',
          'Any species that was not recorded is absent'
        ],
        'Shared species would be counted twice in 31, and imperfect detection prevents a claim of absence.'
      ),
      trueFalse(
        'If incoming solar energy is 340 W/m² and 100 W/m² is reflected, the effective temperature is calculated from 340 W/m².',
        false,
        'Only absorbed energy counts: 340 − 100 = 240 W/m², which gives about 255 K.'
      ),
      fillBlank(
        'A logistic population with K = 500 grows fastest when it has ____ individuals.',
        '250',
        'The growth rate rN(1 − N/K) has its maximum at N = K/2.'
      ),
      ordering(
        'Follow energy from sunlight to new herbivore biomass. Put the steps in order.',
        [
          'Plants fix energy by photosynthesis',
          'Plants use part of it in respiration',
          'Herbivores eat part of the net production',
          'Herbivores assimilate part of the food',
          'Part of the assimilated energy becomes new biomass'
        ],
        'Gross production comes first. Each later step passes on only part of the energy.'
      ),
      matching(
        'Match each term of the water balance with its meaning.',
        [
          ['P', 'Rain and snow that reach the catchment'],
          ['Q', 'Water that leaves in the river'],
          ['ET', 'Water that returns to the air from soil and plants'],
          ['ΔS', 'Change in soil water, groundwater and snow']
        ],
        'P = Q + ET + ΔS over a stated period.'
      ),
      openQuestion(
        'Explain why a stock and a flux need different units.',
        'A stock is an amount at a time, while a flux is an amount transferred per unit time.',
        'State the reservoir boundary and the time interval.'
      )
    ],
    [
      {
        daysAgo: 8,
        minutes: 15,
        answers: [
          'correct',
          'correct',
          { chose: ['The mean observed richness is 15.5 species per plot'] },
          { chose: ['true'] },
          {
            wrote: '500',
            score: 0,
            feedback:
              'At N = K the growth is zero. The maximum is halfway, where there are many parents and still some room.'
          },
          'correct',
          'correct',
          {
            wrote: 'A stock is how much there is and a flux is how much moves.',
            score: 0.5,
            feedback:
              'The distinction is right, but the question asks about units. Give an example of each, such as Pg C and Pg C per year.'
          }
        ]
      },
      {
        daysAgo: 3,
        minutes: 12,
        answers: [
          'correct',
          'correct',
          { chose: ['The mean observed richness is 15.5 species per plot'] },
          'correct',
          'correct',
          'correct',
          'correct',
          {
            wrote:
              'A stock is an amount in a reservoir at one moment, for example Pg C in the atmosphere. A flux is a transfer across the boundary during an interval, so its unit needs a time, for example Pg C per year.',
            score: 1,
            feedback: 'Complete: you give both units, the boundary and the time interval.'
          }
        ]
      }
    ]
  );
  const calculations = createFlashcards(
    project,
    'Calculations — quick recall',
    [
      ['How do you convert a mass of carbon to a mass of CO₂?', 'Multiply by 44/12, about 3.67.'],
      [
        'What effective temperature corresponds to 240 W/m² absorbed?',
        'About 255 K, or −18 °C: divide by σ and take the fourth root.'
      ],
      ['How many litres is 20 mm of rain on 25 m²?', '500 L, because 1 mm on 1 m² is 1 litre.'],
      [
        'What is the doubling time when r = 0.5 per year?',
        'ln 2 / 0.5, about 1.4 years, while growth is exponential.'
      ],
      [
        'Mark 40, catch 50, find 10 marked. How large is the population?',
        '40 × 50 / 10 = 200, if it is closed and all animals are equally likely to be caught.'
      ],
      [
        'Two lists have 12 and 18 species and share 6. What is the Jaccard index?',
        '6 / (12 + 18 − 6) = 0.25.'
      ]
    ],
    [{ daysAgo: 4, ratings: ['good', 'hard', 'easy', 'good', 'good', 'again'] }]
  );

  return { cards, quiz, calculations };
}
