Lecture 9, plus the discussion afterwards in the corridor.

If all $m$ nulls are true and the tests are independent:

$$
P(\text{at least one false positive}) = 1-(1-\alpha)^m
$$

| Tests | With $\alpha=0.05$ |
| ---: | ---: |
| 1 | 5.0% |
| 5 | 22.6% |
| 10 | 40.1% |
| 20 | 64.2% |

Four groups compared in pairs already make $\binom{4}{2} = 6$ tests. For six independent tests it would be 26.5%; pairwise tests share groups, so they are not independent and the formula is only a guide.

## Two different promises

- **FWER**, family-wise error rate: probability of *any* false positive in the family
- **FDR**, false discovery rate: expected *share* of false positives among the rejections

FWER suits a few confirmatory tests where one mistake is costly. FDR suits screening thousands of genes and following up the hits.

## Same five p-values, three answers

Sorted: 0.001, 0.008, 0.012, 0.030, 0.041.

| Rank | p | Bonferroni | Holm | Benjamini–Hochberg |
| ---: | ---: | --- | --- | --- |
| 1 | 0.001 | 0.010 ✓ | 0.010 ✓ | 0.010 ✓ |
| 2 | 0.008 | 0.010 ✓ | 0.0125 ✓ | 0.020 ✓ |
| 3 | 0.012 | 0.010 ✗ | 0.0167 ✓ | 0.030 ✓ |
| 4 | 0.030 | 0.010 ✗ | 0.025 ✗ | 0.040 ✓ |
| 5 | 0.041 | 0.010 ✗ | stop | 0.050 ✓ |

How each limit is made:

1. **Bonferroni**: always $\alpha/m$
2. **Holm**: $\alpha/m$, then $\alpha/(m-1)$, and so on. Start from the *smallest* p and stop at the first failure
3. **BH**: rank $\times\ \alpha/m$. Find the *largest* p under its limit and reject it **and everything smaller**

In the homework I kept going after Holm failed at rank 4 and accepted 0.041, because $0.041 < 0.05$. Not allowed: stop means stop.

Checked:

```python
from statsmodels.stats.multitest import multipletests

p = [0.001, 0.008, 0.012, 0.030, 0.041]
for method in ("bonferroni", "holm", "fdr_bh"):
    reject, adjusted, *_ = multipletests(p, alpha=0.05, method=method)
    print(method, reject.sum(), adjusted.round(3).tolist())
```

```text
bonferroni 2 [0.005, 0.04, 0.06, 0.15, 0.205]
holm 3 [0.005, 0.032, 0.036, 0.06, 0.06]
fdr_bh 5 [0.005, 0.02, 0.02, 0.038, 0.041]
```

2, 3 and 5 rejections from identical data. So the method has to be chosen **before** looking.

Holm is never worse than Bonferroni and makes the same promise with no extra assumptions. Then why does everybody use Bonferroni? Because you can do it in your head, apparently.

## Hidden multiplicity

The corridor discussion. You can do many tests and *write* only one:

- five outcomes measured, one mentioned
- subgroups: women, men, under 25, smokers…
- with and without outliers
- "we looked at the data every week"

The remedy is not only arithmetic:

> Say what the main analysis is before seeing the data, and label the rest **exploratory**.

## To do

- [x] Recalculate Holm in the homework
- [ ] Learn when Tukey's HSD is preferred (all pairwise means after ANOVA)
- [ ] One paragraph: why does correction reduce power?
