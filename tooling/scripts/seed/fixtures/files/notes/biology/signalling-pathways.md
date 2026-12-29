General pattern: **signal → receptor → relay → response → switch off**. I always forget the last one, and it is the one that explains the diseases.

## 1. G-protein-coupled receptor (adrenaline in liver)

1. Adrenaline binds the β-adrenergic receptor
2. The receptor makes G$_s$ swap GDP for GTP
3. Gα–GTP leaves and activates **adenylyl cyclase**
4. ATP → cAMP
5. cAMP frees the catalytic subunits of **PKA**
6. PKA → phosphorylase kinase → glycogen phosphorylase → glucose

**Off:** Gα hydrolyses its own GTP, phosphodiesterase removes cAMP, phosphatases undo the phosphorylations.

*Cholera toxin* locks Gα$_s$ in the GTP form → cAMP stays high → Cl⁻ and water are lost into the gut.

## 2. Receptor tyrosine kinase (EGF)

1. Ligand → two receptors dimerise
2. They phosphorylate each other on tyrosines
3. Grb2 and Sos dock → **Ras** swaps GDP for GTP
4. Raf → MEK → ERK
5. ERK enters the nucleus → transcription, division

**Off:** Ras-GAP speeds up GTP hydrolysis. The usual Ras mutation (G12) blocks exactly that, so Ras stays on *without a signal*.

## 3. PLC branch

PIP₂ is cut into two messengers:

- **IP₃** → opens Ca²⁺ channels in the ER
- **DAG** → stays in the membrane, activates PKC with Ca²⁺

## 4. Steroid hormones

Lipid-soluble, so they cross the membrane. The receptor is *inside* and acts as a transcription factor. Slower (hours) but long-lasting.

## Comparison

| | GPCR | RTK | Steroid |
| --- | --- | --- | --- |
| Receptor | 7 helices, membrane | membrane, enzyme | cytosol or nucleus |
| Speed | seconds | minutes to hours | hours |
| Second messenger | cAMP, Ca²⁺, IP₃ | mostly none (Ras cascade) | none |
| Amplification | very high | high | via transcription |

## Why have so many steps?

- **Amplification**: one hormone → many cAMP → many PKA targets
- **Control points**: each step can be regulated
- **Specificity**: same messenger, different proteins in each cell. Adrenaline makes the liver release glucose and the heart beat harder, both through cAMP.

> Seminar point: the signal does not "contain" the response. The cell's own set of proteins decides.

## Unsure about

- Is a scaffold protein there for speed or to avoid crosstalk? Both? Look at Ste5 in yeast.
- How does insulin fit? It is an RTK, but the PI3K → Akt → GLUT4 branch is the important one for glucose uptake.
