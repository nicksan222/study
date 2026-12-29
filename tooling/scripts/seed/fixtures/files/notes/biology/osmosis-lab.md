**Aim:** estimate the water potential of potato tissue from the change in mass of cylinders left in sucrose solutions.

Worked with Chiara. We shared the balance with the next bench, so some cylinders waited longer than others (see problems).

## Method

1. Cut cylinders with the same cork borer, trim to 4.0 cm, remove all the peel.
2. Blot, weigh, note the starting mass.
3. Three cylinders per concentration, 45 minutes at room temperature.
4. Blot the same way every time and weigh again.

Percentage change, not grams, because the cylinders did not start at the same mass:

$$
\%\Delta m = \frac{m_{final}-m_{initial}}{m_{initial}}\times 100
$$

## Results (means of three)

| Sucrose (mol/L) | Initial (g) | Final (g) | Change (%) |
| ---: | ---: | ---: | ---: |
| 0.0 | 2.51 | 2.83 | +12.7 |
| 0.2 | 2.48 | 2.60 | +4.8 |
| 0.4 | 2.53 | 2.43 | −4.0 |
| 0.6 | 2.50 | 2.22 | −11.2 |
| 0.8 | 2.47 | 2.09 | −15.4 |

The line crosses zero between 0.2 and 0.4. Interpolating:

$$
0.2 + 0.2\times\frac{4.8}{4.8+4.0}\approx 0.31\ \text{mol/L}
$$

At that concentration there is no net movement of water, so the water potential of the solution equals that of the tissue. With $\Psi_s=-iCRT$, $i=1$ for sucrose, $T=293$ K:

$$
\Psi_s = -(0.31)(0.00831)(293)\approx -0.75\ \text{MPa}
$$

## What it means

- In distilled water the cells gain water and become **turgid**. The wall stops them bursting; an animal cell would lyse.
- At 0.6 and 0.8 the cylinders were visibly floppy. The cells lose turgor and then *plasmolyse*: the membrane pulls away from the wall.
- The curve flattens at the end, because there is less water left to lose easily.

## Problems with our data

- One 0.4 cylinder weighed much less than the other two. We kept it, but it moves the mean by more than 1 percentage point.
- Blotting was not consistent. Too little blotting makes the mass look higher.
- 45 minutes might not be long enough to reach equilibrium.
- Three cylinders from **the same potato** are not three independent samples. Good link with the statistics course!

## For the write-up

- [x] Table with units in the header
- [x] Graph with a line of best fit, zero marked
- [ ] Add range bars from the three replicates
- [ ] Rewrite the conclusion without saying "sucrose moved in"; the point is that **water** moves
- [ ] Compare with a textbook value and cite it
