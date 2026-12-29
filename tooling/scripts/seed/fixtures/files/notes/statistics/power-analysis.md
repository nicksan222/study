*Computer lab 4. Partner: Sara. We finished only the first two exercises.*

| | $H_0$ true | $H_0$ false |
| --- | --- | --- |
| Reject | Type I error, $\alpha$ | **power**, $1-\beta$ |
| Do not reject | correct | Type II error, $\beta$ |

My memory trick: Type **I** = **I**magined an effect. Type II = missed one that was there.

## Four quantities, one equation

Fix three and the fourth follows:

- effect size $d$ (difference in SD units)
- sample size $n$ per group
- significance level $\alpha$
- power

For comparing two means, two-sided, a good approximation is

$$
n \approx \frac{2\,(z_{1-\alpha/2}+z_{power})^2}{d^2} = \frac{2\,(1.96+0.84)^2}{d^2} \approx \frac{15.7}{d^2}
$$

## Exercise 1: how many people?

```python
from statsmodels.stats.power import TTestIndPower

power = TTestIndPower()
for d in (0.2, 0.5, 0.8):
    n = power.solve_power(effect_size=d, alpha=0.05, power=0.8)
    print(d, round(n, 1))
```

```text
0.2 393.4
0.5 63.8
0.8 25.5
```

Round up: **394, 64 and 26 per group**. We wrote "64 in total" on the worksheet and the tutor crossed it out. It is 128 people.

Half the effect needs four times the sample. It is the $\sqrt{n}$ again, just upside down.

## Exercise 2: power we would have had

For $d=0.5$:

| $n$ per group | Power |
| ---: | ---: |
| 10 | 0.18 |
| 20 | 0.34 |
| 50 | 0.70 |
| 64 | 0.80 |
| 100 | 0.94 |

With 20 per group we would miss a medium effect two times out of three.

## The part that surprised me

We simulated 50,000 studies with a true difference of 0.5 SD and 20 people per group, and then kept only the significant ones:

```python
import numpy as np
from scipy import stats

rng = np.random.default_rng(11)
a = rng.normal(0.0, 1, size=(50_000, 20))
b = rng.normal(0.5, 1, size=(50_000, 20))
p = stats.ttest_ind(b, a, axis=1).pvalue
diff = b.mean(axis=1) - a.mean(axis=1)

print(round(np.mean(p < 0.05), 2), round(diff.mean(), 2), round(diff[p < 0.05].mean(), 2))
```

```text
0.34 0.5 0.83
```

All studies together average 0.5, which is correct. The *significant* ones average 0.83. Small studies that "work" exaggerate the effect (the **winner's curse**), so copying $d$ from one small published study makes the next study too small as well.

## Choosing the effect

1. Ask what difference would *matter in practice*
2. Get the SD from earlier data
   - a pilot is fine for the SD if it is not tiny
   - try a larger SD too, and see how much $n$ moves
3. Divide to get $d$
4. Add people for dropout: with 20% expected loss, $64/0.8 = 80$ per group

Do **not** compute power afterwards from the observed effect. It is only the p-value in other clothes. Look at the confidence interval instead.

## Left to do

- [ ] Exercise 3 (paired design): why does it need fewer people?
- [x] Send Sara the plot
- [ ] Write one sentence that states power properly: effect, $n$, $\alpha$, test
