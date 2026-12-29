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

export function createStatisticsMaterials(project: ProjectHarness) {
  const cards = createFlashcards(
    project,
    'Statistics — key concepts',
    [
      [
        'What is a standard error?',
        'The standard deviation of the sampling distribution of an estimator.'
      ],
      [
        'What happens to the standard error when sample size quadruples?',
        'For independent observations with fixed variance, it halves because it scales as 1/√n.'
      ],
      ['What is a Type I error?', 'Rejecting a true null hypothesis.'],
      [
        'What is statistical power?',
        'The probability of rejecting the null under a specified alternative.'
      ],
      [
        'What is a sampling frame?',
        'The list or mechanism used to reach units. Units missing from it cannot be selected.'
      ],
      [
        'Does a larger sample remove selection bias?',
        'No. It reduces random error; the systematic error stays largely unchanged.'
      ],
      [
        'What does the 95% in a 95% confidence interval refer to?',
        'The long-run coverage of the procedure over repeated samples, when its assumptions hold.'
      ],
      [
        'Define the p-value.',
        'The probability, under the null model and its assumptions, of a statistic at least as extreme as the one observed.'
      ],
      [
        'What is a Type II error?',
        'Not rejecting a null hypothesis that is false. Its probability is one minus the power.'
      ],
      [
        'When do you use t instead of 1.96?',
        'When σ is estimated from the sample, above all when n is small. For n = 4 the multiplier is 3.18.'
      ],
      [
        'What is a residual?',
        'Observed value minus fitted value. A positive residual lies above the fitted line.'
      ],
      [
        'What does a funnel shape in a residual plot suggest?',
        'The variance of the errors changes with the fitted value.'
      ],
      [
        'What is Cohen’s d for two independent groups?',
        'The difference between the means divided by the pooled standard deviation.'
      ],
      [
        'How does Bonferroni adjust m tests?',
        'It compares each p-value with α/m, which keeps the family-wise error rate at or below α.'
      ]
    ],
    [
      { daysAgo: 12, ratings: ['good', 'hard', 'again', 'again', 'good', 'good'] },
      {
        daysAgo: 9,
        ratings: ['good', 'good', 'hard', 'again', 'easy', 'good', 'again', 'hard', 'again', 'good']
      },
      {
        daysAgo: 5,
        ratings: [
          'easy',
          'good',
          'good',
          'hard',
          'good',
          'easy',
          'hard',
          'good',
          'good',
          'again',
          'good',
          'good'
        ]
      },
      {
        daysAgo: 2,
        ratings: [
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'hard',
          'good',
          'good',
          'easy',
          'good',
          'hard',
          'good'
        ]
      }
    ]
  );
  const quiz = createQuiz(
    project,
    'Statistics — practice',
    [
      choice(
        'Which change reduces the standard error of a mean?',
        'Increasing the sample size',
        [
          'Increasing the population variance',
          'Raising the confidence level',
          'Replacing the mean with the total'
        ],
        'For independent data, the standard error is σ/√n. The confidence level changes the multiplier, not the standard error.'
      ),
      choice(
        'What does a small p-value provide?',
        'Evidence against the null model',
        [
          'The probability the null is true',
          'The size of the effect',
          'Proof that the alternative is true'
        ],
        'A p-value measures the extremeness of the data conditional on the null model.'
      ),
      multipleChoice(
        'Which details belong in a results report?',
        ['Effect estimate', 'Uncertainty interval', 'Sample size'],
        ['Only the significance threshold'],
        'Magnitude and uncertainty help interpret a result beyond a binary decision.'
      ),
      ordering(
        'Put the steps of a planned test in order.',
        [
          'State the null and alternative hypotheses',
          'Fix the test and significance level',
          'Collect the data',
          'Compute the statistic and p-value',
          'Report the estimate with its interval'
        ],
        'The hypotheses and decision rule come before the data, so the result cannot influence them.'
      ),
      matching(
        'Match each term with its meaning.',
        [
          ['Type I error', 'Rejecting a true null'],
          ['Type II error', 'Not rejecting a false null'],
          ['Power', 'Probability of rejecting under a specified alternative'],
          ['Bias', 'Systematic deviation of an estimator']
        ],
        'The first three describe a test; bias describes an estimator and does not shrink just because n grows.'
      ),
      trueFalse(
        'After computing a 95% confidence interval of 70.04 to 73.96, there is a 95% frequentist probability that the mean lies inside it.',
        false,
        'The mean is fixed. The 95% describes how often the procedure covers it over repeated samples.'
      ),
      fillBlank(
        'With mean 72, standard deviation 10 and 100 independent observations, the estimated standard error is ____.',
        '1',
        'Divide the standard deviation by the square root of the sample size: 10/√100 = 1.'
      ),
      openQuestion(
        'A study of 16 people reports “no effect, p = 0.33”. Explain why this conclusion is too strong.',
        'A large p-value does not show that the effect is zero. A small sample has low power and a wide interval, which may include effects that matter. Report the estimate and interval and call the result inconclusive.',
        'Distinguish absence of evidence from evidence of absence, and mention power or interval width.'
      )
    ],
    [
      {
        daysAgo: 8,
        minutes: 13,
        answers: [
          'correct',
          { chose: ['The probability the null is true'] },
          { chose: ['Effect estimate', 'Uncertainty interval'] },
          'correct',
          'correct',
          { chose: ['true'] },
          'correct',
          {
            wrote: 'The p-value is not small enough, so they cannot say anything about the effect.',
            score: 0.4,
            feedback:
              'You are right to be cautious. Explain why: 16 people give low power and a wide interval, and that interval shows which effects are still possible.'
          }
        ]
      },
      {
        daysAgo: 3,
        minutes: 10,
        answers: [
          'correct',
          'correct',
          { chose: ['Effect estimate', 'Uncertainty interval'] },
          'correct',
          'correct',
          'correct',
          'correct',
          {
            wrote:
              'Not finding an effect is different from showing there is none. With 16 people the power is low unless the effect is large, so a real effect could be missed. They should give the estimate and its interval, which is probably wide.',
            score: 0.9,
            feedback:
              'Very good. To complete it, say that an interval containing both zero and important effects makes the result inconclusive.'
          }
        ]
      }
    ]
  );
  const methods = createFlashcards(
    project,
    'Methods and formulas — quick recall',
    [
      [
        'What is the standard error of a proportion?',
        '√(p(1 − p)/n). For fixed n it is largest at p = 0.5.'
      ],
      [
        'What is the design effect for equal clusters of size m?',
        'Approximately 1 + (m − 1)ρ, where ρ is the intraclass correlation.'
      ],
      [
        'About how many people per group detect d = 0.5 with 80% power?',
        '64 per group for a two-sided two-sample t test at the 5% level.'
      ],
      [
        'Holm: where do you start and when do you stop?',
        'Start with the smallest p-value and stop at the first one above its limit.'
      ],
      [
        'Why can R² be high when a line is the wrong model?',
        'A line can follow the overall trend of a curve. The residuals still show the missed pattern.'
      ],
      [
        'Twelve people are measured before and after. How many differences do you analyse?',
        'Twelve. The data are paired, so a paired t test has 11 degrees of freedom.'
      ]
    ],
    [{ daysAgo: 4, ratings: ['good', 'again', 'good', 'hard', 'good', 'easy'] }]
  );

  return { cards, quiz, methods };
}
