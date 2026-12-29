Mixed problems from the workshop. I did them closed-book first, then corrected in **bold**.

## Problem 1: name the mechanism

| Observation | My answer | Correct? |
| --- | --- | --- |
| Rate rises linearly with concentration, no maximum | simple diffusion | ✓ |
| Rate levels off, no ATP needed, downhill | carrier | ✓ |
| Solute accumulates inside; stops when Na⁺ is removed | primary active | ✗ → **secondary active** |
| Stops within seconds when ATP is removed | primary active | ✓ |

**Why I got the third wrong:** I read "accumulates against the gradient" and stopped. The Na⁺ dependence is the clue.

## Problem 2: how much can SGLT accumulate?

Two Na⁺ per glucose, Na⁺ 145 mM outside and 12 mM inside, $V_m = -70$ mV, 37 °C.

Free energy for one Na⁺ entering:

$$
\Delta G_{Na} = RT\ln\frac{12}{145} + F(-0.070)
$$

- chemical part: $2.58 \times (-2.49) = -6.4$ kJ/mol
- electrical part: $96.5 \times (-0.070) = -6.8$ kJ/mol
- total: **−13.2 kJ/mol**, so −26.4 for two

Maximum glucose ratio:

$$
\frac{[G]_{in}}{[G]_{out}} = e^{26.4/2.58} \approx 28\,000
$$

That is a *theoretical* limit: real cells leak glucose out through GLUT2 on the other side, which is the whole point in the gut.

With **one** Na⁺ it would be only $e^{5.1}\approx 170$. Squaring the ratio is why the stoichiometry matters.

## Problem 3: crossing an epithelium

Glucose from the gut to the blood:

1. **Apical** side: SGLT1, 2 Na⁺ + glucose, *uphill* for glucose
2. **Basolateral** side: GLUT2, *downhill*
3. Na⁺/K⁺-ATPase on the basolateral side keeps Na⁺ low

If the pump were on the apical side as well, Na⁺ would be thrown back into the gut and there would be no net absorption.

*Oral rehydration salts* contain both glucose and sodium for exactly this reason: they are absorbed together, and water follows.

## Problem 4: read the diagram

The channel in the diagram lets ions through in both directions. The arrow shows the **net** flux. If I raised the inside concentration enough, the arrow would flip without changing the protein.

## Score and plan

Got 7 out of 10. Mistakes:

- [x] Secondary active transport (redone, fine now)
- [ ] Signs in $\Delta G$: always write "in/out" and "moving in" first
- [ ] Include the electrical term for ions. Forgot it **twice**.
