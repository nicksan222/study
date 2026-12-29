Lecture 5 began with tea instead of formulas, and it finally made sense.

## The tea experiment

Fisher's example: a lady says she can taste whether milk or tea was poured first. Eight cups, four of each, random order. She knows there are four of each and has to pick the four "milk first" cups.

**Null model:** she cannot tell, so every choice of four cups is equally likely.

$$
\binom{8}{4} = 70
$$

| Correct "milk first" cups | Ways | Probability |
| ---: | ---: | ---: |
| 4 | 1 | 0.014 |
| 3 | 16 | 0.229 |
| 2 | 36 | 0.514 |
| 1 | 16 | 0.229 |
| 0 | 1 | 0.014 |

All four right: $1/70\approx 0.014$, hard to explain by guessing. Three *or more*: $17/70\approx 0.243$, which is not convincing at all.

What I like here is that nobody assumed a normal distribution. The probabilities come from the **random order of the cups**, so the design creates the null model.

## General recipe

1. State the reference model: value *and* assumptions
2. Choose a statistic that gets large when the null is a bad description
3. Work out its distribution under the null
4. Compare the observed value with that distribution

$$
z = \frac{\text{estimate} - \text{null value}}{\text{standard error}}
$$

With the workshop sample and $H_0:\mu=70$: $z=(72-70)/1=2$.

## Coin exercise (done at home)

16 heads in 20 tosses. Under $H_0: p = 0.5$ we expect 10, with SD $\sqrt{20\times 0.5\times 0.5}\approx 2.24$.

```python
from math import comb

p_upper = sum(comb(20, k) for k in range(16, 21)) / 2**20
print(round(p_upper, 4), round(2 * p_upper, 4))
```

```text
0.0059 0.0118
```

I first added only $k=16$. No: "at least as extreme" means the whole tail, and for a two-sided alternative **both** tails.

## A null is more than "= 0"

If the test rejects, any part of the model may be wrong:

- the parameter value (what we hope)
- independence, e.g. the same person measured twice
- equal variances or the distribution shape
- the sampling itself

If the lady had *seen* the cups being filled, the null would also be rejected, and not because of her palate.

## Vocabulary for the exam

- **$H_0$ and $H_1$ are about parameters.** Write $\mu = 70$, never $\bar x = 70$
- **One- or two-sided** is decided before looking at the data
- "Fail to reject $H_0$" is right; "accept $H_0$" or "prove $H_0$" costs marks
- Equality always sits in $H_0$

## Still open

- [ ] Is the null ever *exactly* true? The lecturer smiled and said "ask me after the exam"
- [x] Work out the 70 combinations by hand
- [ ] Try the same counting idea on the eight values in `measurements.csv`
