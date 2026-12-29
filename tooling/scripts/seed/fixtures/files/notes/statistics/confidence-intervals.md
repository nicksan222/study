Thursday seminar, room changed again. Starting point: the interval from the handout.

$$
72 \pm 1.96\times 1 \;\Rightarrow\; [70.04,\ 73.96]
$$

## What may I say about it?

We voted on five sentences. My votes are in the second column, and I am not proud of them.

| Sentence | Me | Correct |
| --- | :---: | :---: |
| About 95% of intervals built this way cover $\mu$ | yes | **yes** |
| There is a 95% probability that $\mu$ is in [70.04, 73.96] | yes | no |
| 95% of the observations are in this interval | no | no |
| 95% of future sample means will land in it | yes | no |
| $\mu = 70$ would be rejected at the 5% level (two-sided, same SE) | ? | **yes** |

The parameter is fixed and the *interval* is random. Once it is computed, it covers $\mu$ or it does not. The 95% belongs to the **method**.

Number three: with SD 10, individual values spread over tens of points. An interval 4 points wide cannot hold 95% of them.

## 1.96 or t?

1.96 is for a known $\sigma$, or a large $n$. If $s$ is estimated from the sample, use $t_{n-1}$:

| $n$ | df | multiplier |
| ---: | ---: | ---: |
| 4 | 3 | 3.182 |
| 10 | 9 | 2.262 |
| 25 | 24 | 2.064 |
| 100 | 99 | 1.984 |

At $n=100$ the $t$ interval is 70.02 to 73.98, so the handout's version is fine as "approximate". At $n=4$ it is not fine at all. I simulated 100,000 samples of four:

```python
import numpy as np

rng = np.random.default_rng(3)
x = rng.normal(71, 2.5, size=(100_000, 4))
m = x.mean(axis=1)
se = x.std(axis=1, ddof=1) / 2

for crit in (1.960, 3.182):
    print(crit, round(np.mean(abs(m - 71) < crit * se), 3))
```

```text
1.96 0.856
3.182 0.95
```

So a "95%" interval with 1.96 and four observations really covers about 86% of the time.

## By hand, with the control group

Values 68, 72, 70, 74 from `measurements.csv`:

1. Mean: $284/4 = 71$
2. Squared deviations: $9+1+1+9 = 20$, so $s=\sqrt{20/3}=2.58$
3. $SE = 2.58/\sqrt{4} = 1.29$
4. $71 \pm 3.182\times 1.29$, which gives **66.9 to 75.1**

Four values, eight points of width. Honest, at least.

## What changes the width

- higher confidence → wider
- more spread → wider
- larger $n$ → narrower, by $\sqrt{n}$
- bias → **no change**, which is the dangerous one

To get a margin of $E$ I need $n = (1.96\,\sigma/E)^2$. With $\sigma=10$ and $E=1$: 384.16, always round **up**, so 385.

## Overlap trap

Two 95% intervals can overlap a little while the difference is still significant. To compare two groups, build *one* interval for the **difference**.

- [x] Memorise the correct sentence, word for word
- [ ] Exercise 6: interval for a proportion
- [ ] Explain it to Luca without using "probability that"
