Statistics clinic, 40 minutes, three of us and one whiteboard. Goal: write an honest limitations paragraph for the field report.

## Four different problems

| Problem | Example | What helps |
| --- | --- | --- |
| Imperfect detection | a beetle under a stone | repeat visits, more methods |
| Misidentification | two similar grasses | photos, an "unsure" column |
| Sampling variation | plot A has 14, plot B has 17 | more plots |
| Bias | only surveying at noon in the sun | better design |

More plots reduce the third one. They do **nothing** for the last one: you just get a very precise wrong answer.

## If I miss it, is it absent?

Suppose a species *is there* and one 20-minute search finds it with probability $p = 0.4$. The chance of finding it at least once in $n$ independent visits is

$$
1-(1-0.4)^n
$$

| Visits | Found at least once |
| ---: | ---: |
| 1 | 40% |
| 2 | 64% |
| 3 | 78% |
| 5 | 92% |
| 6 | 95% |

So after our single visit a species like that would be missing from the list more often than not. The 0.4 is an assumption for practice; we never estimated $p$. If detection is easier on paving than in long grass, the habitat comparison is affected as well.

## How uncertain are our means?

Meadow: 14 and 17, mean 15.5.

1. $s = \sqrt{\dfrac{(14-15.5)^2+(17-15.5)^2}{2-1}} \approx 2.12$
2. $SE = 2.12/\sqrt{2} = 1.5$
3. 95% interval with 1 degree of freedom, $t = 12.71$: $15.5 \pm 19.1$

That interval includes *negative* species. I thought I had made a calculator error. No, that is simply what two plots can tell you. Woodland edge has $SE = 1.0$ and $20 \pm 12.7$; paved margin has $SE = 1.0$ and $7 \pm 12.7$.

Best presentation: show all six points, give the means, and don't pretend to test anything.

## Counting animals you can't all see

Mark–recapture: mark 40 snails, come back, catch 50, of which 10 are marked.

$$
\hat N = \frac{40 \times 50}{10} = 200
$$

The Chapman version, less biased for small samples, gives $\dfrac{41 \times 51}{11} - 1 \approx 189$.

Assumes a closed population, marks that stay on, and equal chances of being caught. If marked snails learn to hide, there are fewer recaptures and $\hat N$ comes out too **high**.

## Draft paragraph

> Each habitat was represented by two plots, visited once. Equal area (25 m²) and effort (20 minutes) make the counts comparable, but some species will have been missed, and detection may differ between habitats. The results describe observed richness on one occasion, not complete inventories.

- [x] Send the draft to Tom
- [ ] Replace "proves" with "is consistent with" everywhere
- [ ] Ask how many plots would be reasonable next year
