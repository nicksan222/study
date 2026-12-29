G₁ → S → G₂ → M. The checkpoints ask a question before the cell commits to something it cannot undo.

## The three questions

| Checkpoint | Question | If the answer is no |
| --- | --- | --- |
| G₁/S (restriction point) | Big enough? Growth signals? DNA intact? | arrest, or leave to G₀ |
| G₂/M | Is replication finished? Any damage? | Cdk1 stays inhibited |
| Spindle assembly (in M) | Is **every** kinetochore attached? | anaphase is delayed |

## Cyclins and Cdks

The Cdk level is fairly constant. The **cyclin** goes up and down, so the activity does too.

- Cyclin D–Cdk4/6: responds to growth factors in G₁
- Cyclin E–Cdk2: commits to S
- Cyclin A–Cdk2: S phase
- Cyclin B–Cdk1: entry into M (this is MPF)

Cdk1 is a good example of layered control. It needs cyclin B, *and* an activating phosphate, *and* the removal of inhibitory phosphates (Wee1 adds, **Cdc25** removes).

## G₁ in more detail

1. Growth factor → cyclin D is made
2. Cyclin D–Cdk4/6 phosphorylates **Rb**
3. Rb lets go of E2F
4. E2F turns on S-phase genes, including cyclin E
5. Cyclin E–Cdk2 phosphorylates more Rb → positive feedback, no way back

### DNA damage

ATM/ATR → Chk1/Chk2 → p53 is stabilised → **p21** is transcribed → Cdk2 is blocked. If the damage cannot be repaired, p53 can trigger apoptosis.

## Spindle checkpoint

One unattached kinetochore is enough to keep the brake on (Mad2 and friends hold Cdc20). When the last one attaches:

- APC/C–Cdc20 becomes active
- *securin* is destroyed → separase is free → cohesin is cut → **sister chromatids separate**
- cyclin B is destroyed → Cdk1 activity drops → exit from mitosis

This explains the counts in my microscope note: a cell can wait in metaphase, but once anaphase starts it is over quickly. Fewer anaphases on a slide is what I would expect.

## Cancer link

- **Oncogene** = accelerator stuck down. One altered copy can be enough (Ras, cyclin D).
- **Tumour suppressor** = brake missing. Usually both copies are lost (Rb, p53).
- Taxol stabilises microtubules, so the spindle checkpoint never gets satisfied.

## Quick self-test

1. Why does a cell without p53 not divide faster by itself, but become more dangerous?
2. What would you see if securin could not be degraded?
3. Which checkpoint does colchicine activate, and in which phase do cells pile up?

*(Answers: 1. it loses the damage response, mutations accumulate; 2. arrest before anaphase; 3. spindle assembly, metaphase-like arrest.)*
