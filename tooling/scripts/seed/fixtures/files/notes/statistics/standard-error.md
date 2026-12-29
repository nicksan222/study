I lost two marks on this in the first problem sheet, so I am writing it out slowly.

**SD** = how much *observations* differ from each other.
**SE** = how much the *estimate* would differ from sample to sample.

| | Standard deviation $s$ | Standard error $s/\sqrt{n}$ |
| --- | --- | --- |
| Describes | the data | the sample mean |
| When $n$ grows | settles near $\sigma$ | shrinks towards 0 |
| Use it to say | "scores vary by about 10 points" | "the mean is known to about 1 point" |

## Where the root comes from

For independent observations with the same variance:

$$
\operatorname{Var}(\bar X) = \frac{1}{n^2}\sum_{i=1}^{n}\operatorname{Var}(X_i) = \frac{n\sigma^2}{n^2} = \frac{\sigma^2}{n}
$$

Take the square root and that is it: $SE = \sigma/\sqrt{n}$. **Independence** is used in the first step (no covariance terms). If observations are positively correlated, the true SE is bigger than the formula says.

## The workshop example

$n=100$, mean 72, $s=10$:

$$
SE = \frac{10}{\sqrt{100}} = 1
$$

My mistake on the sheet: I computed $10/100 = 0.1$. Quick check to avoid it: quadruple $n$, and the SE must *halve*.

| $n$ | SE when $s = 10$ |
| ---: | ---: |
| 25 | 2.00 |
| 100 | 1.00 |
| 400 | 0.50 |
| 1,600 | 0.25 |

Going from 1.00 to 0.25 costs 1,500 extra people. Precision gets expensive.

## Does the population have to be normal?

No, not for the SE. I tested it on an exponential population (very skewed, mean 10 and SD 10), with 20,000 samples of each size:

```python
import numpy as np

rng = np.random.default_rng(7)
for n in (25, 100, 400):
    means = rng.exponential(10, size=(20_000, n)).mean(axis=1)
    print(n, round(means.std(ddof=1), 2), 10 / n**0.5)
```

```text
25 1.98 2.0
100 0.99 1.0
400 0.5 0.5
```

Middle column: spread of the simulated means. Right column: the formula. The shape matters for a different question, whether the means look *normal*, and that is what the central limit theorem is about.

## Other standard errors on the formula sheet

- Proportion: $\sqrt{p(1-p)/n}$, largest at $p = 0.5$
- Difference of two independent means: $\sqrt{s_1^2/n_1 + s_2^2/n_2}$. The variances **add**, even though we subtract the means
- Sampling without replacement from a small population: multiply by about $\sqrt{1-n/N}$. For 400 out of 12,000 that is 0.98, so ignore it

## Reading graphs

Error bars are useless without a label. They can show SD, SE or a 95% interval, and SE bars look the neatest because they are the shortest. When I make a figure: write *what the bars are* and *what n is* in the caption.

- [x] Correct problem 2 on the sheet
- [ ] Practise the difference-of-means SE with unequal groups
- [ ] Learn $n-1$ in $s$: one degree of freedom goes on estimating the mean
