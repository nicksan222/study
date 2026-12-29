**Question for today:** the test says p = 0.009. Fine, but *how big* is the difference?

Data: `measurements.csv`, four control and four treatment samples.

| | Control | Treatment |
| --- | ---: | ---: |
| Values | 68, 72, 70, 74 | 76, 79, 75, 78 |
| Mean | 71 | 77 |
| Sum of squares | 20 | 10 |
| SD | 2.58 | 1.83 |

## 1. Raw difference

$77-71 = \mathbf{6}$ units. If the unit means something to the reader, start here and maybe stop here.

## 2. Standardised: Cohen's d

$$
s_p = \sqrt{\frac{20+10}{4+4-2}} = \sqrt{5}\approx 2.24 \qquad d = \frac{6}{2.24}\approx 2.68
$$

First attempt: I averaged the two SDs, $(2.58+1.83)/2 = 2.21$. Close here, but the rule is to pool the **variances**.

Small samples overestimate, so Hedges multiplies by about $1-3/(4\cdot 6-1) = 0.87$:

$$
g \approx 0.87\times 2.68 \approx 2.33
$$

## 3. With uncertainty

$$
SE = 2.24\sqrt{\tfrac14+\tfrac14} = 1.58 \qquad t = \frac{6}{1.58} = 3.79
$$

With 6 degrees of freedom the multiplier is 2.447, so the 95% interval for the difference is $6\pm 3.87$: from **2.1 to 9.9**.

For $d$ the interval goes from about 0.6 to 4.7 (noncentral $t$, done with software). That is anything from "medium" to "gigantic". Eight samples tell us the direction, not the size.

## Is 2.68 "large"?

Cohen's 0.2, 0.5 and 0.8 are for when you have *nothing* better to compare with. A $d$ of 2.68 in a controlled bench measurement may be ordinary, while $d=0.1$ for a cheap treatment given to millions may be important. Compare with other studies in the same field.

## Significant but tiny

From the tutorial: 100,000 people **per group**, $d = 0.02$.

$$
z = \frac{0.02}{\sqrt{2/100000}} = 4.47,\qquad p < 0.001
$$

The interval is 0.011 to 0.029 SD. We are very sure that the effect is almost nothing.

The opposite case: difference of 5, SD 10, eight per group. $SE = 5$, $t = 1$, p = 0.33, interval −5.7 to 15.7. That does **not** show "no effect". The interval contains zero *and* effects that would matter.

|  | Narrow interval | Wide interval |
| --- | --- | --- |
| **Near zero** | probably negligible | we don't know |
| **Far from zero** | clear and large | promising, repeat it |

This little table is worth more than the p-value.

## Other effect sizes to recognise

- $r$ and $R^2$: association, explained variance
- risk *difference* and risk *ratio*. From 2% to 1% is "half the risk" and also "one point less". Give both
- odds ratio: not a risk ratio unless the event is rare

## Next

- [x] Redo $s_p$ with variances
- [ ] Interval for a risk difference (exercise 11)
- [ ] Put these numbers in the reporting workshop
