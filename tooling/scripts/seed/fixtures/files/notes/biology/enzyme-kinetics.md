Lecture 6. One curve and two parameters, and I must be able to draw it from memory.

## Michaelis–Menten

$$
v_0 = \frac{V_{max}[S]}{K_m + [S]}
$$

Assumptions, because they ask for them: initial rates only (almost no product), $[S] \gg [E]$, and a steady state for ES.

- $V_{max} = k_{cat}[E]_{total}$ → depends on **how much enzyme** I put in
- $K_m$ is the [S] at half $V_{max}$ → does *not* depend on enzyme amount
- $k_{cat}/K_m$ → efficiency; the upper limit is how fast they meet (about $10^8$–$10^9$ M⁻¹s⁻¹)

Sanity checks: when $[S]=K_m$, $v=V_{max}/2$. When $[S]=9K_m$, $v=0.9V_{max}$. So going from half speed to 90% needs **nine times** more substrate.

## Practical: alkaline phosphatase

Absorbance at 405 nm, one reading every 15 s for 3 minutes, slope from the straight part only.

| [S] (mM) | v₀ (µmol/min) |
| ---: | ---: |
| 0.5 | 2.0 |
| 1.0 | 3.3 |
| 2.0 | 5.0 |
| 4.0 | 6.7 |
| 8.0 | 8.0 |

By eye: $V_{max}\approx 10$ and $K_m\approx 2$ mM. Check with [S] = 8:

$$
v = \frac{10 \times 8}{2 + 8} = 8.0\ \checkmark
$$

Careful: 8.0 is the highest *measured* value, **not** $V_{max}$. I almost wrote that.

## Inhibitors

| Type | Binds | Apparent $K_m$ | Apparent $V_{max}$ |
| --- | --- | --- | --- |
| Competitive | free E, active site | ↑ | same |
| Uncompetitive | ES only | ↓ | ↓ |
| Pure non-competitive | E and ES equally | same | ↓ |
| Mixed | both, unequally | ↑ or ↓ | ↓ |

Competitive: factor $\alpha = 1 + [I]/K_i$, and enough substrate can win. Statins and methotrexate are the usual examples.

### Lineweaver–Burk

$$
\frac{1}{v} = \frac{K_m}{V_{max}}\cdot\frac{1}{[S]} + \frac{1}{V_{max}}
$$

- y-intercept: $1/V_{max}$
- x-intercept: $-1/K_m$
- competitive: lines meet **on the y-axis**
- uncompetitive: *parallel* lines

Good for recognising patterns, bad for estimating values: the smallest rates have the biggest error and end up furthest from the origin. Use non-linear regression for the real numbers.

## Not Michaelis–Menten

Haemoglobin (a carrier, not an enzyme, but the same idea) and many regulated enzymes give a **sigmoid** curve. Cooperativity: binding one makes the next easier. PFK-1 is the one to know: ATP inhibits it, AMP activates it.

## To fix before the exam

- [ ] Do problem set 3, questions 4–7, without the table
- [x] Remember units for $k_{cat}$: s⁻¹
- [ ] Explain why temperature raises the rate and then kills it
