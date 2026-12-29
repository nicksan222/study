import { code, heading, math, table } from '#tooling/seed/builders/content';
import { bullets, prose, section, steps, subsection } from '#tooling/seed/builders/rich-text';
import { createPage } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createStatisticsPages(project: ProjectHarness) {
  const review = createPage(project, {
    title: 'Statistics — worked revision',
    description:
      'Always state the population, sampling method, estimate, and uncertainty. A confidence interval describes the performance of a procedure across repeated samples.',
    blocks: [
      prose(
        'Always state the population, sampling method, estimate, and uncertainty. Most lost marks come from a correct calculation followed by a sentence that claims too much.'
      ),
      section('1. From population to estimate'),
      table([
        ['Term', 'Meaning', 'What can go wrong'],
        ['Population', 'The group you want to describe', 'Left vague in the answer'],
        ['Frame', 'The list used to reach it', 'Undercoverage'],
        ['Sample', 'The units selected', 'Self-selection'],
        ['Respondents', 'The units observed', 'Nonresponse']
      ]),
      prose(
        '**Bias** and **precision** are separate. A larger sample reduces random error but leaves systematic error largely unchanged.'
      ),
      section('2. Standard error'),
      prose(
        'What is a standard error? The standard deviation of the *sampling distribution* of an estimator. For the mean of independent observations:'
      ),
      math('SE(\\bar x) = \\frac{s}{\\sqrt{n}}'),
      prose(
        'When the sample size quadruples and the variance is fixed, it halves because it scales as $1/\\sqrt{n}$.'
      ),
      section('3. Confidence intervals'),
      prose(
        'A confidence interval describes the performance of a procedure across repeated samples: about 95% of such intervals cover the fixed parameter when the assumptions hold.'
      ),
      math('\\text{estimate} \\pm \\text{critical value} \\times SE'),
      bullets(
        'Use 1.96 when $\\sigma$ is known or $n$ is large.',
        'Use $t_{n-1}$ when $\\sigma$ is estimated from a small sample.',
        [
          'Do not say that the parameter has a 95% probability of being inside.',
          'The interval varies between samples.',
          'The parameter does not.'
        ]
      ),
      section('4. Tests and errors'),
      table([
        ['Decision', 'Null is true', 'Null is false'],
        ['Reject', 'Type I error', 'Correct; its probability is the power'],
        ['Do not reject', 'Correct', 'Type II error']
      ]),
      prose(
        'A **Type I error** is rejecting a true null hypothesis. **Statistical power** is the probability of rejecting the null under a specified alternative.'
      ),
      prose(
        'A *p-value* is the probability, under the null model, of a statistic at least as extreme as the observed one. It is not the probability that the null is true.'
      ),
      subsection('What moves power?'),
      table([
        ['Change', 'Power'],
        ['Larger true effect', 'Rises'],
        ['Larger sample', 'Rises'],
        ['More variation', 'Falls'],
        ['Stricter significance level', 'Falls']
      ]),
      section('5. Several tests'),
      math('P(\\text{at least one false positive}) = 1-(1-\\alpha)^m'),
      prose(
        'This holds for $m$ independent tests of true nulls. At the 5% level, ten tests give about 40%. **Holm** controls the chance of any false positive; **Benjamini–Hochberg** controls the expected share of false positives among the rejections.'
      ),
      section('Checklist for a written answer'),
      steps(
        'Name the population and how the sample was drawn.',
        'Give the estimate with its unit.',
        'Give the interval and its level.',
        'Name the test and report the exact p-value.',
        'State one limitation that belongs to *this* study.'
      )
    ]
  });
  const workbook = createPage(project, {
    title: 'Statistics — workshop',
    description:
      'Four problems with worked solutions, from one mean to a comparison of two groups.',
    blocks: [
      prose('Cover the solutions and write your interpretation in a full sentence each time.'),
      section('Problem 1 — One mean'),
      prose('A sample of 100 observations has mean 72 and standard deviation 10.'),
      math('SE = \\frac{s}{\\sqrt{n}} = \\frac{10}{\\sqrt{100}} = 1'),
      table([
        ['Quantity', 'Value'],
        ['Mean', '72'],
        ['Standard error', '1'],
        ['Approximate interval', '70.04 to 73.96']
      ]),
      prose(
        'The interpretation depends on the sampling design and model assumptions. If the 100 observations are volunteers, the arithmetic is unchanged but the interval says little about the wider population.'
      ),
      section('Problem 2 — Test a reference value'),
      prose('Use the same sample to test $\\mu = 70$ against a two-sided alternative.'),
      math('z = \\frac{72-70}{1} = 2, \\qquad p \\approx 0.046'),
      prose(
        'The null is rejected at the 5% level, but only just. This agrees with the interval, whose lower limit is slightly above 70. With $t_{99}$ instead of the normal distribution, $p \\approx 0.048$.'
      ),
      section('Problem 3 — Plan the next study'),
      prose('How many observations give a 95% margin of error of 1 when $\\sigma = 10$?'),
      math('n = \\left(\\frac{1.96 \\times 10}{1}\\right)^2 = 384.16'),
      steps(
        'Round **up**: 385 observations.',
        'For a margin of 0.5, the requirement is four times larger: 1536.64, so 1,537.',
        'Add people for expected nonresponse, then ask whether the nonresponse could cause bias.'
      ),
      section('Problem 4 — Compare two groups'),
      prose('The file `measurements.csv` holds four control and four treatment samples.'),
      table([
        ['Group', 'Values', 'Mean', 'SD'],
        ['Control', '68, 72, 70, 74', '71', '2.58'],
        ['Treatment', '76, 79, 75, 78', '77', '1.83']
      ]),
      subsection('Solution'),
      steps(
        'The difference is $77 - 71 = 6$.',
        'The pooled variance is $(20 + 10)/6 = 5$.',
        'The standard error is $\\sqrt{5(1/4 + 1/4)} \\approx 1.58$.',
        'With 6 degrees of freedom, $t \\approx 3.79$ and $p \\approx 0.009$.',
        'The 95% interval is $6 \\pm 2.447 \\times 1.58$, or about 2.1 to 9.9.'
      ),
      prose('An exact permutation test needs only the standard library:'),
      code(
        'from itertools import combinations\n\ny = [68, 72, 70, 74, 76, 79, 75, 78]\ntotal = sum(y)\nextreme = 0\nfor chosen in combinations(y, 4):\n    diff = sum(chosen) / 4 - (total - sum(chosen)) / 4\n    extreme += abs(diff) >= 6\nprint(extreme, round(extreme / 70, 3))',
        'python'
      ),
      code('2 0.029'),
      prose(
        'Only 2 of the 70 possible splits are as extreme as the observed one. Both tests suggest a difference, but the interval is wide. All control samples also come first in the file, so ask whether **measurement order** could explain part of it.'
      )
    ]
  });
  const guide = createPage(project, {
    title: 'Choosing a test — decision guide',
    description: 'Start from the question and the design, then pick the method and check it.',
    blocks: [
      heading('Which method fits this question?'),
      prose('Answer these before opening any software. The data type alone is not enough.'),
      steps(
        'What is the **outcome**: a measurement, a category or a count?',
        'How many groups are there, or is the predictor numeric?',
        [
          'Are the observations independent?',
          'The same person measured twice gives paired data.',
          'Students in one class are clustered.'
        ],
        'What is the main comparison, decided in advance?'
      ),
      table([
        ['Question', 'Usual method', 'Report'],
        ['Is one mean different from a reference?', 'One-sample t test', 'Mean and interval'],
        ['Do two independent means differ?', 'Welch t test', 'Difference and interval'],
        ['Did the same people change?', 'Paired t test', 'Mean change and interval'],
        ['Do three or more means differ?', 'One-way ANOVA', 'Planned or adjusted comparisons'],
        ['Are two categories associated?', 'Chi-squared test', 'Difference in proportions'],
        ['Does a numeric predictor matter?', 'Linear regression', 'Slope and interval']
      ]),
      section('Check before you trust it'),
      bullets(
        '**Independence** comes from the design. No plot can repair it.',
        '**Shape**: look at the residuals, especially when the sample is small.',
        '**Spread**: Welch does not assume equal variances.',
        '**Chi-squared**: expected counts should not be very small; use Fisher’s exact test if they are.'
      ),
      section('Two short examples'),
      prose(
        'Twelve runners are timed before and after a training plan. The observations come in pairs, so analyse the twelve **differences**, not two groups of twelve.'
      ),
      prose(
        'Three teaching methods are compared on one exam score. Start with ANOVA; for all pairwise comparisons, use an adjusted method such as Tukey’s. Three separate unadjusted tests would raise the false-positive rate.'
      )
    ]
  });

  return { review, workbook, guide };
}
