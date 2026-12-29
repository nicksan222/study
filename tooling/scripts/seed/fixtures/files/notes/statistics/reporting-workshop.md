Task: write the results paragraph for `measurements.csv` in under 120 words. We swapped papers with another pair and marked them.

## My first draft

> The treatment was highly significant (p < 0.05), which proves that it works.

Marco's comments, in order of pain:

1. "Highly"? Significance has no volume knob
2. Which test? How many samples?
3. How big is the difference?
4. *Proves*?
5. Works at what?

## Getting the numbers again

```python
import pandas as pd
from scipy import stats

data = pd.read_csv("measurements.csv")
control = data.query("group == 'control'").response
treatment = data.query("group == 'treatment'").response

test = stats.ttest_ind(treatment, control)
low, high = test.confidence_interval()
print(round(test.statistic, 2), round(test.pvalue, 3))
print(round(low, 2), round(high, 2))
```

```text
3.79 0.009
2.13 9.87
```

**Does the choice of test matter?** I tried three:

| Test | p | Assumes |
| --- | ---: | --- |
| Student's $t$, 6 df | 0.009 | normal errors, equal variances |
| Welch's $t$, 5.4 df | 0.011 | normal errors |
| Exact permutation | 0.029 | labels exchangeable |

The last one is the tea experiment again. There are 70 ways to choose four of the eight values, and only 2 give a difference of 6 or more in either direction, so $2/70 = 0.029$. With four per group, a two-sided p-value **cannot** go lower than that.

All three point the same way. I report the first because it was the one in the plan, and mention the others.

## Second draft

> Mean response was 77.0 (SD 1.8, n = 4) in the treatment group and 71.0 (SD 2.6, n = 4) in the control group. The difference was 6.0 units (95% CI 2.1 to 9.9; two-sample t test, t(6) = 3.79, p = 0.009). The assignment of samples and the measurement order were not recorded, so a systematic difference between the groups cannot be excluded. With eight samples, the size of the effect is uncertain.

74 words. Marco gave it 9/10 and wants to know what the unit is. So do I: the file doesn't say.

## Checklist I will use from now on

- **Design**
  - who or what was measured
  - how they were selected
  - how they were assigned to groups
- **n** for each group, and what counts as one unit
- **Estimate** with its unit
- **Uncertainty**: say *95% CI*, not only "±"
- **Test**: name, statistic, df, exact p
- **Limits**: specific to this study, not "more research is needed"

## Words to swap

| Instead of | Write |
| --- | --- |
| proves | is consistent with, suggests |
| no effect (p = 0.33) | the data are inconclusive |
| trend towards significance | give the interval |
| 5.9998 | 6.0 |

## Rounding

Mean and SD: one decimal more than the data. P-values: two or three decimals. Round only at the **end**. With $s_p$ rounded to 2.2 I got $d=2.73$ instead of 2.68.

## Before the exam

- [x] Rewrite the paragraph
- [ ] Do the same for the workshop sample (mean 72, 95% CI 70.04 to 73.96, n = 100)
- [ ] Ask whether the exam wants APA style
- [ ] Time myself: 12 minutes for a results paragraph
