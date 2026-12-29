import { code, math, table } from '#tooling/seed/builders/content';
import { bullets, prose, section, steps, subsection } from '#tooling/seed/builders/rich-text';
import { createPage } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createEnvironmentPages(project: ProjectHarness) {
  const review = createPage(project, {
    title: 'Ecosystem systems — revision',
    description:
      'Distinguish stocks from flows, compare observations at equal effort, and connect carbon storage, energy transfer, habitat and water.',
    blocks: [
      prose(
        'Carbon, energy, water and populations look like separate chapters, but each is a balance between what enters and what leaves. Learn that method once and use it four times.'
      ),
      section('1. Stocks and fluxes'),
      prose(
        'A **stock** is an amount stored within a defined reservoir at a specified time. A **flux** is a transfer per unit time between defined reservoirs.'
      ),
      math('\\Delta C = (F_{in} - F_{out})\\,\\Delta t'),
      steps(
        'Draw the *boundary* of the system.',
        'Name the stock and its unit.',
        'List every input and output with a unit that includes time.',
        'State the interval, then calculate the change.'
      ),
      prose(
        'A stock can keep growing while its inputs fall. It shrinks only when the outputs are larger than the inputs.'
      ),
      section('2. Carbon'),
      table([
        ['Process', 'From', 'To'],
        ['Photosynthesis', 'Atmosphere', 'Living biomass'],
        ['Respiration', 'Living biomass', 'Atmosphere'],
        ['Decomposition', 'Dead material and soil', 'Mostly the atmosphere'],
        ['Combustion', 'Biomass or fossil deposits', 'Atmosphere'],
        ['Gas exchange', 'Atmosphere or ocean', 'The other one']
      ]),
      prose(
        'Production has three levels. *GPP* is all the carbon fixed, *NPP* subtracts the respiration of the plants, and *NEP* subtracts the respiration of the whole ecosystem.'
      ),
      section('3. Energy'),
      prose(
        'The teaching budget has $340$ W/m² arriving, $100$ reflected and $240$ absorbed. At balance, $240$ W/m² leaves as thermal radiation.'
      ),
      math('T_e = \\left(\\frac{240}{5.67\\times10^{-8}}\\right)^{1/4} \\approx 255\\ \\text{K}'),
      prose(
        'The surface is warmer, at about $288$ K, because the atmosphere absorbs thermal radiation and returns part of it.'
      ),
      subsection('Energy in food webs'),
      bullets(
        'Only part of the production is **eaten**.',
        'Only part of the food is **assimilated**; the rest leaves in faeces.',
        [
          'Only part of what is assimilated becomes **new biomass**.',
          'The rest is respired and leaves as heat.'
        ]
      ),
      section('4. Water'),
      math('P = Q + ET + \\Delta S'),
      prose(
        'Impervious surfaces reduce infiltration. Runoff then peaks higher and earlier, and less water reaches the soil and groundwater.'
      ),
      section('5. Observations'),
      prose(
        'Detection depends on time, area and method, so unequal effort can distort comparisons of observed richness. Imperfect detection also means a species can be present without being observed: no observation does **not** establish absence.'
      ),
      section('Before you hand in the paper'),
      bullets(
        'Does every flux have a time in its unit?',
        'Did you use *absorbed* energy, not incoming energy, for the temperature?',
        'Did you write “observed richness” and not “number of species”?',
        'Did you separate a difference between places from an effect of a change?'
      )
    ]
  });
  const workbook = createPage(project, {
    title: 'Environmental Science — workshop',
    description: 'Five problems with worked solutions, from the field survey to the energy budget.',
    blocks: [
      prose(
        'Try each problem on paper first. The survey and the energy values come from the course files; the other numbers are chosen for practice.'
      ),
      section('Problem 1 — Read the survey'),
      prose(
        'All plots use equal area (25 m²) and survey duration (20 minutes). Calculate the mean observed richness of each habitat.'
      ),
      table([
        ['Habitat', 'Observed species', 'Mean', 'Possible total for both plots'],
        ['Meadow', '14, 17', '15.5', '17 to 31'],
        ['Woodland edge', '21, 19', '20', '21 to 40'],
        ['Paved margin', '6, 8', '7', '8 to 14']
      ]),
      subsection('Solution'),
      prose(
        'The last column is a range because the file does not name the species. The minimum assumes that the smaller list is contained in the larger one; the maximum assumes that no species is shared. The survey records observations, not proof of complete species inventories.'
      ),
      code(
        "plots = {'meadow': (14, 17), 'woodland edge': (21, 19), 'paved margin': (6, 8)}\n\nfor habitat, seen in plots.items():\n    print(habitat, sum(seen) / len(seen), max(seen), sum(seen))",
        'python'
      ),
      section('Problem 2 — A carbon balance'),
      prose(
        'In one year the atmosphere receives $11$ Pg C, and land and ocean take up $3$ Pg C each. Find the change in its stock, and express it in ppm of CO₂ ($1$ ppm is about $2.13$ Pg C).'
      ),
      math('\\Delta C = C_{in} - C_{out} = 11 - 6 = 5\\ \\text{Pg C} \\approx 2.3\\ \\text{ppm}'),
      prose(
        'The balance refers to a defined boundary, the atmosphere, and a defined interval, one year.'
      ),
      section('Problem 3 — Change the albedo'),
      prose(
        'Incoming solar energy stays at $340$ W/m², but the reflected part rises from $100$ to $105$. What happens to the effective temperature?'
      ),
      steps(
        'The albedo rises from $100/340 = 0.294$ to $105/340 = 0.309$.',
        'Absorbed energy falls from $240$ to $235$ W/m².',
        'The effective temperature falls from $255.1$ K to $253.7$ K.'
      ),
      prose(
        'The change is about $1.3$ K. The model has no feedbacks and does not give the temperature at the ground.'
      ),
      section('Problem 4 — Follow the energy'),
      prose(
        'A grassland has a net primary production of $8000$ kJ/m² per year. Herbivores eat 25% of it, assimilate 40% of what they eat and turn 40% of that into biomass.'
      ),
      math('8000 \\times 0.25 \\times 0.40 \\times 0.40 = 320\\ \\text{kJ/m}^2\\text{ per year}'),
      prose(
        'The overall efficiency is 4%. The remaining energy is not destroyed: uneaten plants and faeces feed decomposers, and respiration releases heat.'
      ),
      section('Problem 5 — Logistic growth'),
      prose(
        'A population has $r = 0.5$ per year and $K = 500$. Calculate its growth at four sizes.'
      ),
      math('\\frac{dN}{dt} = rN\\left(1-\\frac{N}{K}\\right)'),
      table([
        ['N', '1 − N/K', 'Growth per year'],
        ['100', '0.8', '40'],
        ['250', '0.5', '62.5'],
        ['400', '0.2', '40'],
        ['550', '−0.1', '−27.5']
      ]),
      prose(
        'Growth is fastest at $K/2$. Above $K$ it is negative, so the population shrinks towards $K$.'
      )
    ]
  });
  const fieldwork = createPage(project, {
    title: 'Field survey — planning sheet',
    description: 'What to decide, record and check before the next visit to the plots.',
    blocks: [
      prose(
        'The first survey used six plots, two in each of three habitats, and one visit. This sheet keeps what worked and repairs what limited the conclusions.'
      ),
      section('Question'),
      prose(
        'Does **observed plant and animal richness per plot** differ between meadow, woodland edge and paved margin when area, time and method are equal?'
      ),
      section('Keep the same'),
      bullets(
        'Plots of 25 m².',
        'A search of 20 minutes for each plot.',
        'The same definition of what counts as a species record.'
      ),
      section('Change'),
      table([
        ['First survey', 'Next survey', 'Reason'],
        ['Two plots per habitat', 'At least five', 'Estimate the variation between plots'],
        ['One visit', 'Three visits', 'Find species that are easy to miss'],
        ['Totals only', 'Species names', 'See how many species are shared'],
        ['No individual counts', 'Counts or cover', 'Calculate a diversity index'],
        ['Plots chosen by eye', 'Random positions', 'Avoid choosing the attractive spots']
      ]),
      section('On the day'),
      steps(
        'Mark the corners and photograph the plot.',
        'Write the weather, the start time and the observers.',
        ['Search for exactly 20 minutes.', 'Stop the clock while you identify a specimen.'],
        'Put doubtful identifications in a separate column.',
        'Compare the two record sheets before you leave.'
      ),
      section('How many visits?'),
      prose(
        'If one visit detects a species with probability $p$, then $n$ independent visits detect it at least once with probability:'
      ),
      math('1-(1-p)^n'),
      prose(
        'With $p = 0.4$, three visits give 78% and six visits give 95%. The value of $p$ is assumed here; repeated visits would let us estimate it.'
      ),
      section('Record sheet'),
      code(
        'plot,habitat,visit,start_time,species,count,certain\nA,meadow,1,,,,\nA,meadow,2,,,,',
        'csv'
      )
    ]
  });

  return { review, workbook, fieldwork };
}
