Two models, one idea: does the growth *per individual* stay the same when it gets crowded?

| | Exponential | Logistic |
| --- | --- | --- |
| Equation | $dN/dt = rN$ | $dN/dt = rN(1-N/K)$ |
| Growth per individual | constant | falls as $N$ rises |
| Shape | J | S |
| Reasonable when | few individuals, lots of resources | a limit starts to matter |

## Worked example

$r = 0.5$ per year, $K = 500$, $N_0 = 20$. The solution is

$$
N(t) = \frac{K}{1 + \frac{K-N_0}{N_0}e^{-rt}} = \frac{500}{1+24e^{-0.5t}}
$$

| Year | Exponential | Logistic |
| ---: | ---: | ---: |
| 0 | 20 | 20 |
| 2 | 54 | 51 |
| 4 | 148 | 118 |
| 6 | 402 | 228 |
| 8 | 1,092 | 347 |
| 10 | 2,968 | 430 |

For the first two years you could hardly tell them apart. **Early data can't tell you where the limit is.**

I checked the table at my desk:

```python
from math import exp

for t in range(0, 11, 2):
    print(t, round(20 * exp(0.5 * t)), round(500 / (1 + 24 * exp(-0.5 * t))))
```

## Things to read off

- Doubling time while growth is exponential: $\ln 2 / 0.5 \approx 1.4$ years
- Fastest growth at $N = K/2 = 250$: $0.5 \times 250 \times 0.5 = 62.5$ individuals per year
- It reaches 250 after $\ln 24/0.5 \approx 6.4$ years
- At $N=100$ *and* at $N=400$ the growth is 40 per year. Few parents in one case, strong crowding in the other.
- At $N = 550$ the growth is $-27.5$: above $K$ the population shrinks

My mistake: I wrote that growth is fastest "at the start, when there is most food". The growth **per individual** is highest then. The growth of the **population** peaks in the middle.

## What does K mean in the field?

Not a number written on the landscape. It changes with rainfall, habitat and competitors.

- *Density-dependent*: food shortage, disease, competition for nest sites
- *Density-independent*: a frost, a flood, a fire

Real populations can overshoot $K$ and crash, because births respond with a delay. The smooth S has no delay in it.

## Fisheries link

Taking 62.5 per year from a stock at exactly 250 is the *maximum sustainable yield* in this model. In practice it's risky: one bad year pushes $N$ below 250, growth falls under the catch, and the same quota now drives the stock down.

### For the tutorial

- [ ] Sketch $dN/dt$ against $N$ (a hump, not an S!)
- [ ] Problem 5, the one with emigration
- [ ] Bring an example of r- and K-type life histories, and say why the split is too simple
