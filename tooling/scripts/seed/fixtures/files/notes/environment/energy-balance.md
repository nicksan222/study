Problem class on `energy-budget.json`. The file says these are *rounded teaching values*, not observations, so I should never quote them as measurements.

```json
{ "incomingSolarMean": 340, "reflectedSolar": 100, "absorbedSolar": 240, "outgoingThermalAtBalance": 240 }
```

All in W/m².

## Where does 340 come from?

Sunlight arriving at the top of the atmosphere is about 1361 W/m² on a surface facing the Sun. The Earth intercepts it as a disc ($\pi R^2$) but spreads it over a sphere ($4\pi R^2$):

$$
\frac{1361}{4} \approx 340\ \text{W/m}^2
$$

## Step 1: albedo

$$
\alpha = \frac{100}{340} \approx 0.294
$$

About 29% is reflected. Absorbed: $340 - 100 = 240$, which matches the file. ✓

## Step 2: effective temperature

At balance, outgoing thermal = absorbed solar. With Stefan–Boltzmann, $\sigma = 5.67\times10^{-8}$ W/m²/K⁴:

$$
T_e = \left(\frac{240}{5.67\times10^{-8}}\right)^{1/4} \approx 255\ \text{K} \approx -18\ ^\circ\text{C}
$$

**What I did wrong the first time:** I put 340 in the bracket and got 278 K. It looks believable, which is why it is dangerous. Reflected light never heats anything, so use the *absorbed* value.

## Step 3: why aren't we frozen?

The mean surface temperature is about 288 K, some 33 K warmer than $T_e$. A surface at 288 K emits

$$
\sigma (288)^4 \approx 390\ \text{W/m}^2
$$

but only 240 leaves to space. The atmosphere absorbs the difference, about 150 W/m², and emits part of it back down. That is the greenhouse effect. $T_e$ is the temperature the planet *appears* to have from space, not a prediction for the ground.

## Step 4: change something

Same 340 coming in, different surfaces:

| Reflected | Albedo | Absorbed | $T_e$ |
| ---: | ---: | ---: | ---: |
| 95 | 0.279 | 245 | 256.4 K |
| 100 | 0.294 | 240 | 255.1 K |
| 105 | 0.309 | 235 | 253.7 K |

So 5 W/m² shifts $T_e$ by about 1.3 K, before any feedback.

**Ice–albedo feedback** (positive): warming → less ice → lower albedo → more absorbed → more warming. "Positive" means *amplifying*, not good.

## Balance vs imbalance

- absorbed > outgoing → the system gains energy and warms
- absorbed = outgoing → steady, **not** "no energy moving"
- more greenhouse gas → outgoing falls at first → warming until the balance returns

Compare with carbon: energy is the stock, W/m² are the fluxes. Same bookkeeping!

## Exam checklist

1. Write the balance in words first
2. Use kelvin
3. Take the *fourth* root (square root twice on the calculator)
4. Say what the model leaves out
