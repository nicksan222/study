import type { MaterialId, PageId, SourceId } from '@study/server/api';

import { noteBodies } from '#tooling/seed/builders/content';
import { createNote } from '#tooling/seed/harnesses/index';
import type { Created, ProjectHarness } from '#tooling/seed/harnesses/index';

const body = noteBodies(new URL('../../files/notes/environment/', import.meta.url));

type EnvironmentLinks = Record<'carbon' | 'survey' | 'energy', Created<SourceId>> &
  Record<'review' | 'workbook' | 'fieldwork', Created<PageId>> &
  Record<'cards' | 'quiz' | 'calculations', Created<MaterialId>>;

export function createEnvironmentNotes(project: ProjectHarness, links: EnvironmentLinks) {
  createNote(project, {
    title: 'Carbon reservoirs',
    daysAgo: 14,
    body: body('carbon-reservoirs'),
    chat: [
      [
        'If the average CO2 molecule only stays 4.5 years in the air, why do people say the extra CO2 lasts for centuries?',
        'They answer different questions.\n\n- **Residence time** (your 900/200) follows *one molecule* until it leaves the air.\n- **Adjustment time** follows the *extra amount* until the stock returns towards its earlier level.\n\nMost of the 200 Pg C per year is an exchange: a leaf takes up one molecule, and respiration returns another. The molecule has left, but the stock has not changed.\n\nOnly the **net** uptake lowers the stock. In your example that is 6 Pg C per year, and it would weaken as land and ocean adjusted. Part of the excess then waits for slow ocean mixing and reactions with rocks.'
      ],
      [
        'So if emissions stopped, would the stock fall by 6 every year?',
        'At first it would fall, but not by 6 every year.\n\nThe sinks respond to the *difference* between the atmosphere and the other reservoirs. As CO₂ falls, that difference shrinks and so does the uptake. The curve is steep at the start and then flattens.\n\nYour mass balance is still right for each year. What changes is $F_{out}$, so you cannot copy one year’s value into the next.'
      ]
    ],
    sources: [links.carbon],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Photosynthesis',
    daysAgo: 13,
    body: body('photosynthesis'),
    sources: [links.carbon],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Energy balance',
    daysAgo: 12,
    body: body('energy-balance'),
    chat: [
      [
        'Can you check my effective temperature? I get 255 K but my friend gets 278 K',
        'Yours is right. Your friend used the **incoming** 340 W/m²; you used the **absorbed** 240 W/m².\n\n$$\n\\left(\\frac{340}{5.67\\times10^{-8}}\\right)^{1/4} \\approx 278\\ \\text{K}\n$$\n\nThat would be the temperature of a planet with an albedo of zero. It is the same slip that you describe under step 2.\n\nA quick check for the exam: work backwards. $5.67\\times10^{-8} \\times 255^4 \\approx 240$ W/m², which matches the outgoing thermal value in the file.'
      ],
      [
        'Why does the surface emit 390 if only 240 comes in from the Sun? Isn’t that creating energy?',
        'No, because the Sun is not the surface’s only input. The surface also receives thermal radiation **from the atmosphere**.\n\nCheck the balance at two boundaries:\n\n1. **Top of the atmosphere**: 240 in, 240 out.\n2. **Surface**: sunlight plus radiation from the air in; thermal radiation, evaporation and rising warm air out.\n\nBoth can balance at once. Energy circulates between the surface and the air, so the flux inside the system can be larger than the flux that enters it.\n\nIn an answer, always name the boundary before you compare 390 with 240.'
      ]
    ],
    sources: [links.energy],
    pages: [links.review, links.workbook],
    materials: [links.cards, links.calculations]
  });
  createNote(project, {
    title: 'Food webs',
    daysAgo: 11,
    body: body('food-webs'),
    sources: [links.carbon],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Biodiversity survey',
    daysAgo: 10,
    body: body('biodiversity-survey'),
    chat: [
      [
        'Can I say in the report that the woodland edge is more biodiverse than the meadow?',
        'Not in those words. Your data support a narrower sentence:\n\n> Mean observed richness was 20 species per plot at the woodland edge and 15.5 in the meadow, with equal area and effort.\n\n“Biodiverse” claims more than you measured, for two reasons:\n\n- You recorded **richness** only. Your two invented communities show that the same richness can hide very different evenness.\n- You have **two plots per habitat**, visited once.\n\nYou can add that all the woodland edge plots had higher counts than all the meadow plots. It is true, and it shows the pattern without a test.'
      ],
      [
        'What graph should I use then?',
        'Use a **dot plot**: habitat on the horizontal axis, observed species on the vertical axis, one dot per plot and a short line at each mean.\n\n- Start the vertical axis at zero.\n- Put “25 m², 20 minutes per plot” in the caption.\n- Leave out error bars. With two values, the dots already show everything.\n\nIt also covers the open item in your list about showing individual plots.'
      ]
    ],
    sources: [links.survey],
    pages: [links.fieldwork, links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Population growth',
    daysAgo: 9,
    body: body('population-growth'),
    chat: [
      [
        'I don’t get how growth can be the same at 100 and at 400',
        'Growth is the product of two things that move in opposite directions: how many individuals there are, and how much each one can still add.\n\n| $N$ | $rN$ | $1-N/K$ | Growth per year |\n| ---: | ---: | ---: | ---: |\n| 100 | 50 | 0.8 | 40 |\n| 400 | 200 | 0.2 | 40 |\n\nAt 100 there are few parents, but almost no crowding. At 400 there are four times as many, and each one contributes a quarter as much.\n\nThe two sizes are equally far from 250. That is the symmetry of the hump you still have to sketch.'
      ],
      [
        'Give me a practice question like the ones in the exam',
        'A fish stock follows your model, with $r = 0.5$ per year and $K = 500$. The stock is now at 200, and the quota is 62.5 fish per year.\n\n1. Calculate the natural growth at $N = 200$.\n2. Does the stock rise or fall under this quota?\n3. Explain why a quota that is sustainable at 250 is not sustainable here.\n\nTry it before you look at the fisheries section of your note again.'
      ],
      [
        'Growth is 0.5 × 200 × 0.6 = 60, so it falls by 2.5 a year. It gets worse because lower N means less growth',
        'Correct. One refinement: 2.5 is the rate of decline **at the start**. As $N$ falls, growth falls too, so the decline speeds up, as you say in your last sentence.\n\nFor full marks, add the general rule: a constant quota equal to the maximum yield has no safety margin, because any drop below $K/2$ is amplified.'
      ]
    ],
    sources: [links.survey],
    pages: [links.workbook],
    materials: [links.calculations]
  });
  createNote(project, {
    title: 'Water cycle',
    daysAgo: 8,
    body: body('water-cycle'),
    chat: [
      [
        'Can you check my answer to self-test 2? I said small winter storms cause floods because it is colder so there is more rain',
        'The question says the storm is **small**, so “more rain” cannot be the reason. Look at what the soil was like *before* the storm.\n\n1. In winter, plants transpire little and evaporation is low, so $ET$ is small.\n2. Water from earlier rain stays in the soil.\n3. The soil is close to saturation, so little of the new rain can infiltrate.\n4. Most of it becomes runoff.\n\nYour note already has the key: “a saturated lawn behaves almost like paving”. Frozen ground or melting snow can have the same effect.'
      ]
    ],
    sources: [links.carbon],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Disturbance and succession',
    daysAgo: 7,
    body: body('disturbance-and-succession'),
    sources: [links.carbon, links.survey],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Uncertainty in observations',
    daysAgo: 6,
    body: body('uncertainty-in-observations'),
    chat: [
      [
        'My 95% interval for the meadow is 15.5 ± 19.1. Do I really put that in the report?',
        'The arithmetic is right: $12.71 \\times 1.5 \\approx 19.1$. I would not make it the main result, though.\n\n- With two plots there is **one** degree of freedom, so $t$ is enormous.\n- The interval goes below zero, which is impossible for a count. The normal model is a poor fit here.\n\nShow the six values and the means, and write: “Two plots per habitat are too few to estimate variation between plots reliably.” You can mention the interval once, as the reason for asking for more plots.\n\nFor comparison, with five plots $t$ falls to about 2.78. That is the strongest argument for your question about next year.'
      ]
    ],
    sources: [links.survey],
    pages: [links.fieldwork],
    materials: [links.calculations]
  });
  createNote(project, {
    title: 'Systems synthesis',
    daysAgo: 5,
    body: body('systems-synthesis'),
    chat: [
      [
        'Is my car park essay plan good enough? What is missing?',
        'The structure is strong: you set a boundary first and finish with a judgement. Three additions would raise it.\n\n1. **Link the points.** Losing the plants causes both the drop in photosynthesis *and* the drop in evapotranspiration. Say it once, as a shared cause.\n2. **Use a number.** Mean observed richness was 7 on paving and 15.5 in the meadow. Add straight away that these are different places.\n3. **Make the judgement conditional.** For example, runoff may matter most to people downstream, and habitat loss most if the meadow is rare locally.\n\nIf time is short, cut point 4. The direction of the albedo effect depends on the surface material, so it needs more explanation than it earns.'
      ]
    ],
    sources: [links.carbon, links.survey, links.energy],
    pages: [links.review, links.workbook],
    materials: [links.cards, links.quiz]
  });
}
