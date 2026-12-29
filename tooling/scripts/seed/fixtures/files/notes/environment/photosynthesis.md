Lab day with Priya: pondweed in bottles, one set in the light and one wrapped in foil. The equation is the easy part. The hard part was deciding *which* rate we had measured.

$$
6\,\text{CO}_2 + 6\,\text{H}_2\text{O} \rightarrow \text{C}_6\text{H}_{12}\text{O}_6 + 6\,\text{O}_2
$$

> Plants respire all the time, in the light as well as in the dark. The light bottle only shows what is left over.

## Light and dark bottles

Dissolved oxygen after 4 hours:

| Bottle | Start (mg/L) | End (mg/L) | Change per hour |
| --- | ---: | ---: | ---: |
| Light | 8.0 | 10.4 | +0.60 |
| Dark | 8.0 | 6.8 | −0.30 |

1. The light bottle gives **net** photosynthesis: 0.60 mg O₂/L/h.
2. The dark bottle gives **respiration**: 0.30 mg O₂/L/h.
3. Gross = net + respiration = 0.60 + 0.30 = **0.90** mg O₂/L/h.

I first wrote gross = 0.60 − 0.30, because the dark value has a minus sign. Think about it physically: gross can never be smaller than net.

To express it as carbon, one mole of O₂ (32 g) goes with one mole of C (12 g):

$$
0.90 \times \frac{12}{32} \approx 0.34\ \text{mg C/L/h}
$$

Assumptions hiding here: respiration is the same in light and dark, the 1:1 ratio holds, and the other organisms in the water count too.

## Light response curve

The lecture model was $P_{net} = \dfrac{P_{max} I}{I + K} - R$, with $P_{max}=20$, $K=200$ and $R=2$.

| Light $I$ | Net rate |
| ---: | ---: |
| 0 | −2.0 |
| 50 | 2.0 |
| 100 | 4.7 |
| 200 | 8.0 |
| 400 | 11.3 |
| 800 | 14.0 |

Light is in µmol photons/m²/s and the rate in µmol CO₂/m²/s.

- **Compensation point**: net rate is zero. Here $I = 200 \times 2/18 \approx 22$. Below it the leaf loses carbon.
- At low light, *light* limits. On the plateau, CO₂ supply or enzyme activity does.
- Doubling the light from 400 to 800 adds only 2.7. Same diminishing return as in enzyme kinetics.

## From one leaf to an ecosystem

- **GPP**: all the carbon fixed
- **NPP** = GPP − respiration of the *plants*
- **NEP** = GPP − respiration of *everything*, including decomposers

A mature forest can have a high GPP and an NEP close to zero. So "forests make lots of oxygen" is not evidence that they are storing carbon that year. What stays depends on respiration, decomposition and disturbance, as the handout says.

## Before the lab report

- [x] Convert to hourly rates
- [ ] Say that we had two bottles per treatment, so no strong claims
- [ ] Mention that foil can also change the temperature
- [ ] Label the axis **net**, not just "photosynthesis"
