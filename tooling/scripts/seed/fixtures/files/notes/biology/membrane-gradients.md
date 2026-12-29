Lecture 4 + the transport handout. The main question for every example: **what is moving, which way does it want to go, and who pays?**

## Two parts to every gradient

For an uncharged solute only the concentration difference matters. For an ion there is also the voltage:

$$
\Delta G = RT\ln\frac{[X]_{in}}{[X]_{out}} + zF V_m
$$

Negative $\Delta G$ means moving *in* is favourable. $z$ is the charge, and $V_m$ is about −70 mV in a resting neuron.

### Typical mammalian cell (rounded)

| Ion | Inside (mM) | Outside (mM) | Wants to go |
| --- | ---: | ---: | --- |
| Na⁺ | 12 | 145 | in, strongly |
| K⁺ | 140 | 5 | out, nearly balanced |
| Ca²⁺ | 0.0001 | 1.5 | in, very strongly |
| Cl⁻ | 10 | 110 | close to balanced |

### Nernst check for K⁺ at 37 °C

$$
E_K = 61.5\log_{10}\frac{5}{140} \approx -89\ \text{mV}
$$

The resting potential (−70 mV) is less negative than $E_K$, so K⁺ still leaks slowly *out*. For Na⁺ I get about +67 mV, which explains why opening Na⁺ channels depolarises the cell so quickly.

## Four ways across

- **Simple diffusion**: O₂, CO₂, steroid hormones. No protein, no saturation.
- **Facilitated diffusion**: channels and carriers, always *down* the gradient. Carriers saturate (there is a $V_{max}$); GLUT1 is the standard example.
- **Primary active**: ATP is used directly. Na⁺/K⁺-ATPase: **3 Na⁺ out, 2 K⁺ in** per ATP.
- **Secondary active**: uses a gradient somebody else built. SGLT1 brings in glucose with 2 Na⁺.

## Exam trap: blocking ATP

What happens if I add a mitochondrial poison?

1. Oxygen diffusion: no *direct* effect. (It still depends on the gradient, and consumption falls, so net uptake drops later.)
2. Na⁺/K⁺ pump: slows as soon as ATP runs down.
3. Na⁺–glucose symport: **continues for a while**, because the sodium gradient is a store. It fades as Na⁺ accumulates.

The delay in step 3 is what the worked check in the handout is after. "It stops because there is no ATP" loses the mark.

## Things I keep mixing up

- *Electrogenic* ≠ "makes the whole membrane potential". The pump contributes only a few mV directly; most of the resting potential comes from K⁺ leak through channels.
- At equilibrium particles still move. **Net** flux is zero.
- A channel being open tells you nothing about direction. The gradient decides.
