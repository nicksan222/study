import type { MaterialId, PageId, SourceId } from '@study/server/api';

import { noteBodies } from '#tooling/seed/builders/content';
import { createNote } from '#tooling/seed/harnesses/index';
import type { Created, ProjectHarness } from '#tooling/seed/harnesses/index';

const body = noteBodies(new URL('../../files/notes/statistics/', import.meta.url));

type StatisticsLinks = Record<'sampling' | 'testing' | 'measurements', Created<SourceId>> &
  Record<'review' | 'workbook' | 'guide', Created<PageId>> &
  Record<'cards' | 'quiz' | 'methods', Created<MaterialId>>;

export function createStatisticsNotes(project: ProjectHarness, links: StatisticsLinks) {
  createNote(project, {
    title: 'Sampling frame',
    daysAgo: 14,
    body: body('sampling-frame'),
    chat: [
      [
        'Can a large volunteer poll replace a probability sample?',
        'Not by being large. In your simulation about 842 volunteers gave 43% satisfied when the truth was 60%, because unhappy students answered twice as often.\n\nSample size improves **precision** under a sampling model; it does not fix systematic exclusion. A volunteer poll can still help you to:\n\n- collect ideas for a questionnaire\n- find problems you had not thought of\n\nIt should not be used to estimate the share of *all* students who are satisfied.'
      ],
      [
        'What can weighting repair then? It is on my to-do list',
        'Weighting repairs differences you can **measure and know for the population**. If engineers are 30% of students but 15% of respondents, each engineer counts double.\n\nIt works only if, *within* each group, respondents resemble nonrespondents. In your example the reason for answering is satisfaction itself. Weighting by faculty would not remove that, because unhappy students would still be over-represented inside every faculty.'
      ]
    ],
    sources: [links.sampling],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Standard error',
    daysAgo: 13,
    body: body('standard-error'),
    sources: [links.sampling],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Confidence intervals',
    daysAgo: 12,
    body: body('confidence-intervals'),
    chat: [
      [
        'If I cannot say 95% probability, what do I write in the exam?',
        'Use one sentence for the result and one for the method:\n\n> The estimated mean is 72 (95% CI 70.04 to 73.96). Intervals produced by this procedure cover the true mean in about 95% of repeated samples, if the assumptions hold.\n\nThe first sentence uses the numbers. The second gives the 95% to the **procedure**, not to this particular interval.'
      ],
      [
        'Why do 95% of future sample means not land in my interval?',
        'Because your interval is centred on *your* sample mean, not on $\\mu$.\n\nA future mean varies around $\\mu$ with standard error 1, and your own mean of 72 has its own error. The difference between two independent means therefore has standard error\n\n$$\n\\sqrt{1^2+1^2}\\approx 1.41\n$$\n\nAveraged over repetitions, a second mean falls within ±1.96 of the first about **83%** of the time, not 95%.'
      ]
    ],
    sources: [links.sampling, links.measurements],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Null models',
    daysAgo: 11,
    body: body('null-models'),
    sources: [links.testing],
    pages: [links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'P-values',
    daysAgo: 10,
    body: body('p-values'),
    chat: [
      [
        'Check my power 20% table: 20 true positives, 45 false ones, so 69% false alarms?',
        'Yes. With 100 real effects and power 20%:\n\n| | Significant | Not significant |\n| --- | ---: | ---: |\n| Real effect | 20 | 80 |\n| No effect | 45 | 855 |\n\n$45/65 = 69\\%$. The false positives did not change, because they depend on $\\alpha$ and on the 900 true nulls. What fell was the number of **real** discoveries, so a significant result from a weak study is less convincing.'
      ]
    ],
    sources: [links.testing],
    pages: [links.review],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Power analysis',
    daysAgo: 9,
    body: body('power-analysis'),
    chat: [
      [
        'Why does a paired design need fewer people?',
        'Each person is their own control, so the stable differences *between* people cancel. If both measurements have SD $\\sigma$ and correlation $\\rho$:\n\n$$\nSD_{diff} = \\sigma\\sqrt{2(1-\\rho)}\n$$\n\nWith $\\rho = 0.8$ this is $0.63\\sigma$. For your effect of $0.5\\sigma$, the standardised change is $0.5/0.63\\approx 0.79$, and the normal approximation gives\n\n$$\nn \\approx \\frac{(1.96+0.84)^2}{0.79^2}\\approx 13\n$$\n\nThe exact $t$ calculation asks for 15 pairs, against 128 people in two independent groups. The gain depends on $\\rho$, so say where your value comes from.'
      ]
    ],
    sources: [links.testing],
    pages: [links.guide],
    materials: [links.methods]
  });
  createNote(project, {
    title: 'Regression residuals',
    daysAgo: 8,
    body: body('regression-residuals'),
    chat: [
      [
        'The model with sample number has a higher R². Should I use that one instead?',
        'No. $R^2$ cannot choose between two explanations that are tied together by the design. In your file every control sample comes before every treatment sample.\n\nLook *inside* the groups, where the treatment does not change:\n\n- control: 68, 72, 70, 74, slope **1.6** per sample\n- treatment: 76, 79, 75, 78, slope **0.2** per sample\n\nA steady drift would give similar slopes. Four points per group are too few to settle it, so report the possible confounding and find out the measurement order.'
      ]
    ],
    sources: [links.measurements],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Multiple comparisons',
    daysAgo: 7,
    body: body('multiple-comparisons'),
    sources: [links.testing],
    pages: [links.guide],
    materials: [links.methods, links.quiz]
  });
  createNote(project, {
    title: 'Effect size',
    daysAgo: 6,
    body: body('effect-size'),
    chat: [
      [
        'Can I just say the effect is large because d = 2.68?',
        'Say what it is, then how sure you are. For example:\n\n> The treatment mean was 6.0 units higher (95% CI 2.1 to 9.9; d = 2.68).\n\n"Large" by Cohen’s labels is true, but your own interval for $d$ runs from about 0.6 to 4.7. Two more reasons for care:\n\n1. With four per group, $d$ is biased upwards. Hedges’ $g$ is 2.33.\n2. $d$ divides by the SD, so very uniform samples make it large even when the raw difference is modest.\n\nThe raw difference is the better headline if the reader knows the unit.'
      ],
      [
        'Give me a quick exercise on this',
        'Two studies test the same training plan. Lower times are better.\n\n- Study A: improvement 0.4 s, 95% CI 0.3 to 0.5\n- Study B: improvement 3 s, 95% CI −1 to 7\n\nCoaches say that anything under 1 s does not matter. Place each study in your two-by-two table and write one sentence for each.'
      ]
    ],
    sources: [links.measurements, links.testing],
    pages: [links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Reporting workshop',
    daysAgo: 5,
    body: body('reporting-workshop'),
    chat: [
      [
        'Can you mark this? "The sample mean was 72 (SD 10, n = 100; 95% CI 70.04 to 73.96), significantly different from 70 (p = 0.046)."',
        'The numbers are right and agree with each other. I would give it **7/10**. Missing from your own checklist:\n\n1. **Design**: who are the 100, and how were they selected?\n2. **Test**: name it. The value 0.046 comes from $z = 2$; a $t$ test with 99 degrees of freedom gives 0.048.\n3. **Limits**: one sentence that belongs to this sample.\n\nAlso, say that 70 was the reference value chosen *in advance*. Otherwise the reader may wonder whether you picked it after seeing the interval.'
      ]
    ],
    sources: [links.measurements, links.sampling],
    pages: [links.workbook, links.guide],
    materials: [links.cards, links.quiz]
  });
}
