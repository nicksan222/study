Lecture 3. Four words that I keep mixing up, using the example from class (how satisfied are students with the library?).

| Term | Here |
| --- | --- |
| **Target population** | all 12,000 enrolled students |
| **Sampling frame** | the registry's e-mail list |
| **Sample** | the 400 addresses drawn from the list |
| **Respondents** | the people who actually answer |

Each step down can lose people, and not at random:

- frame ≠ population: *undercoverage* (late enrolments are not on the list yet)
- respondents ≠ sample: *nonresponse*

## Random 400 or 4,000 volunteers?

My first answer was "4,000, because the margin of error is smaller". **Wrong**, and it is the classic exam trap. The formula does give a smaller number:

$$
1.96\sqrt{\frac{0.5\times 0.5}{400}} = 0.049 \qquad 1.96\sqrt{\frac{0.5\times 0.5}{4000}} = 0.015
$$

but it only describes *random* error, and it assumes a probability sample. Nobody drew the volunteers.

I wanted to see it, so I made a fake university where 60% are satisfied. Unhappy students answer the online poll twice as often (10% against 5%). Then I ran both polls 1,000 times:

```python
import numpy as np

rng = np.random.default_rng(1)
satisfied = rng.random(12_000) < 0.60
answers = rng.random((1_000, 12_000)) < np.where(satisfied, 0.05, 0.10)

random_polls = [rng.choice(satisfied, 400, replace=False).mean() for _ in range(1_000)]
volunteer_polls = [satisfied[row].mean() for row in answers]

print(round(satisfied.mean(), 3))
print(round(np.mean(random_polls), 3), round(np.std(random_polls), 3))
print(round(np.mean(volunteer_polls), 3), round(np.std(volunteer_polls), 3))
print(round(answers.sum(axis=1).mean()))
```

```text
0.598
0.599 0.024
0.427 0.017
842
```

The volunteer poll has about 842 answers, *less* spread, and is centred on 43% instead of 60%. By hand it agrees:

$$
\frac{0.6\times 0.05}{0.6\times 0.05 + 0.4\times 0.10} = \frac{0.03}{0.07}\approx 0.43
$$

> Precisely wrong. More volunteers would only make it more precisely wrong.

## Types of probability sample

1. **Simple random**: every subset of size $n$ is equally likely
2. **Stratified**: split by faculty, then draw inside *each* faculty. Helps when faculties differ
3. **Cluster**: draw whole classes. Cheaper, usually less precise

For clusters of size $m$ with intraclass correlation $\rho$, the design effect is $1+(m-1)\rho$. With 20 classes of 20 students and $\rho = 0.05$ it is $1.95$, so 400 students are worth about $400/1.95\approx 205$ independent ones.

## Nonresponse, worst case

Suppose 240 of the 400 answer and 150 of them are satisfied: $150/240 = 62.5\%$. If all 160 silent people were unsatisfied the figure would be $150/400 = 37.5\%$; if all were satisfied, $310/400 = 77.5\%$. A huge range, and no formula with $\sqrt{n}$ shows it.

## To do

- [x] Redo the volunteer question without looking
- [ ] Find out what "weighting" can and cannot repair
- [ ] Ask Elena for her notes on systematic sampling (I arrived late)
