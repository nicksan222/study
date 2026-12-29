> **Definition to learn:** the probability, *assuming the null model and its assumptions*, of a test statistic at least as extreme as the one observed.

Everything below is me trying to break my own bad habits.

## True or false (corrected in red after class)

1. *"p = 0.03 means a 3% chance that the null is true."* **False.** The p-value assumes the null. It cannot also be its probability.
2. *"p = 0.03 means a 3% chance that the result was just luck."* **False**, the same mistake in disguise.
3. *"p = 0.60 shows there is no effect."* **False.** Maybe the sample was too small to see it.
4. *"p = 0.001 means a bigger effect than p = 0.04."* **False.** It could simply be a bigger sample.
5. *"If the null is true, p is below 0.05 in 5% of studies."* **True**, for a continuous statistic with all assumptions met.

I got 2 and 4 wrong.

## Worked: is the mean 70?

Workshop sample: mean 72, SE 1, $n=100$, two-sided.

$$
z = \frac{72-70}{1} = 2
$$

```python
from scipy import stats

z = (72 - 70) / 1
print(round(2 * stats.norm.sf(z), 4))
print(round(2 * stats.t.sf(z, df=99), 4))
```

```text
0.0455
0.0482
```

Slightly below 0.05. The approximate interval, 70.04 to 73.96, *just* misses 70. Of course: a two-sided 5% test and a 95% interval built from the same SE are the same calculation seen from two sides.

And p = 0.0455 is not very different from p = 0.052. One gets called "significant" and the other does not, but the evidence is nearly identical.

## Direction of the conditional

$$
P(\text{data this extreme}\mid H_0) \neq P(H_0\mid \text{data})
$$

To get the second one you need to know how plausible the effect was beforehand. The lecturer's example, for 1,000 tested ideas of which 100 are real, power 80%, $\alpha=0.05$:

| | Significant | Not significant | Total |
| --- | ---: | ---: | ---: |
| Real effect | 80 | 20 | 100 |
| No effect | 45 | 855 | 900 |
| Total | 125 | 875 | 1,000 |

Among the 125 significant results, $45/125 = 36\%$ are false alarms. Not 5%! The 5% is $45/900$, a share of the *true nulls*.

## How to write it

- Give the value: p = 0.03, not "p < 0.05"
- Very small ones: p < 0.001, never "p = 0.000"
- Always next to an **estimate and an interval**

## What makes a p-value dishonest

- stopping data collection as soon as p < 0.05
- trying three outcomes and reporting one
- changing to a one-sided test after seeing the direction (it halves p: 0.0455 becomes 0.0228)

## Before the exam

- [x] Learn the definition, including "at least as extreme"
- [ ] Redo the 1,000-ideas table with power 20%: I expect more than half to be false alarms
- [ ] Flashcards again: Type I and Type II
