import { code, heading, math, table } from '#tooling/seed/builders/content';
import { bullets, prose, section, steps, subsection } from '#tooling/seed/builders/rich-text';
import { createPage } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createBiologyPages(project: ProjectHarness) {
  const review = createPage(project, {
    title: 'Cell biology — exam review',
    description:
      'Compare processes by their energy source and direction of transport. Connect organelle structure to its role in protein production.',
    blocks: [
      prose(
        'Four themes return in every paper: how a protein reaches its destination, how a cell moves solutes, how it makes ATP and how it decides to divide. This page keeps the minimum you need for each and the mistakes that cost marks.'
      ),
      section('1. The secretory pathway'),
      prose(
        'Translation always begins on a ribosome in the **cytosol**. If the growing chain carries a signal sequence, the *signal recognition particle* brings the whole complex to the rough endoplasmic reticulum.'
      ),
      steps(
        'The chain enters the ER lumen through the translocon while it is still being made.',
        [
          'The ER folds and checks it.',
          'Chaperones such as BiP assist folding.',
          'Misfolded protein is exported and degraded.'
        ],
        'COPII vesicles carry it to the *cis* Golgi.',
        'The Golgi modifies it and the *trans*-Golgi network sorts it.',
        'A secretory vesicle fuses with the plasma membrane and releases it.'
      ),
      prose(
        'The protein crosses **one** membrane, at the ER. Every later step uses vesicles, so the ER lumen, the Golgi lumen and the outside of the cell are topologically equivalent.'
      ),
      subsection('Address labels'),
      table([
        ['Signal', 'Destination', 'State on import'],
        [
          'N-terminal signal sequence',
          'ER, then the secretory pathway',
          'Unfolded, during translation'
        ],
        ['Nuclear localisation signal', 'Nucleus', 'Folded'],
        ['Mitochondrial targeting sequence', 'Mitochondrial matrix', 'Unfolded, after translation'],
        ['Mannose 6-phosphate', 'Lysosome', 'Sorted in the Golgi'],
        ['None', 'Cytosol', 'Not imported']
      ]),
      section('2. Crossing a membrane'),
      prose(
        'Ask two questions in this order. Is the solute moving down its **electrochemical** gradient? If not, where does the energy come from?'
      ),
      table([
        ['Mechanism', 'Protein', 'Direction', 'Energy'],
        ['Simple diffusion', 'None', 'Down', 'None'],
        ['Facilitated diffusion', 'Channel or carrier', 'Down', 'None'],
        ['Primary active transport', 'Pump', 'Up', 'ATP, directly'],
        ['Secondary active transport', 'Symporter or antiporter', 'Up', 'Another gradient']
      ]),
      prose('For an ion, the driving force has a chemical part and an electrical part:'),
      math('\\Delta G = RT\\ln\\frac{[X]_{in}}{[X]_{out}} + zFV_m'),
      prose(
        'The sodium–potassium pump exports $3$ Na⁺ and imports $2$ K⁺ for each ATP. Sodium-dependent glucose uptake never touches ATP, but it depends on the gradient that the pump maintains.'
      ),
      section('3. Making ATP'),
      prose(
        'Electron transport and ATP synthesis are separate machines joined by a proton gradient. About $10$ H⁺ are moved for each NADH and $6$ for each FADH₂; roughly $4$ are used for each ATP.'
      ),
      table([
        ['Treatment', 'Oxygen use', 'Gradient', 'ATP'],
        ['Cyanide', 'Falls', 'Falls', 'Falls'],
        ['Oligomycin', 'Falls', 'Rises', 'Falls'],
        ['DNP', 'Rises', 'Falls', 'Falls']
      ]),
      section('4. Deciding to divide'),
      bullets(
        [
          '**G₁/S** asks whether the cell should commit.',
          'Rb holds E2F until Cdk phosphorylates it.'
        ],
        '**G₂/M** asks whether DNA is fully replicated and undamaged.',
        [
          '**Spindle assembly** asks whether every kinetochore is attached.',
          'The anaphase-promoting complex then removes securin and cyclin B.'
        ]
      ),
      section('Before you hand in the paper'),
      bullets(
        'Did you say *which* membrane is crossed?',
        'Did you separate direct from indirect use of ATP?',
        'Did you explain how each signal is switched **off**?',
        'Did you give the direction of every gradient?'
      )
    ]
  });
  const workbook = createPage(project, {
    title: 'Cell Biology — workshop',
    description: 'Four problems with worked solutions on trafficking, transport and kinetics.',
    blocks: [
      prose('Try each problem before you read its solution. Allow about ten minutes for each one.'),
      section('Problem 1 — Follow the label'),
      prose(
        'Pancreatic cells receive radioactive leucine for 3 minutes, then an excess of unlabelled leucine. Samples are fixed at different times. The table gives the share of the label in each compartment.'
      ),
      table([
        ['Compartment', '3 min', '20 min', '120 min'],
        ['Rough ER', '86%', '24%', '8%'],
        ['Golgi', '10%', '58%', '7%'],
        ['Secretory granules and lumen', '4%', '18%', '85%']
      ]),
      subsection('Solution'),
      prose(
        'The peak moves from the rough ER to the Golgi and then to the granules. The unlabelled chase matters: without it, new labelled protein would keep entering the ER and hide the movement. The data show **order**; they do not show that all proteins take this route.'
      ),
      section('Problem 2 — Which way does potassium move?'),
      prose(
        'A cell has 140 mM K⁺ inside and 5 mM outside at 37 °C. Its membrane potential is −70 mV.'
      ),
      math('E_K = 61.5\\log_{10}\\frac{5}{140} \\approx -89\\ \\text{mV}'),
      prose(
        'The membrane is less negative than $E_K$, so the electrical pull inward is too weak to balance the chemical push outward. Net K⁺ movement is **out** of the cell.'
      ),
      section('Problem 3 — Read a rate table'),
      table([
        ['[S] (mM)', 'v₀ (µmol/min)', 'v₀ with inhibitor'],
        ['0.5', '2.0', '1.1'],
        ['2.0', '5.0', '3.3'],
        ['8.0', '8.0', '6.7']
      ]),
      steps(
        'Without inhibitor, $V_{max}=10$ and $K_m=2$ mM fit all three rows.',
        'With inhibitor, $V_{max}=10$ still fits, with an apparent $K_m$ of $4$ mM.',
        'Only $K_m$ changed, so the inhibition is **competitive**.',
        'The factor $1+[I]/K_i$ is $2$, so the inhibitor concentration equals $K_i$.'
      ),
      prose('You can check the second step with a few lines of Python:'),
      code(
        'def rate(s, vmax=10, km=2):\n    return vmax * s / (km + s)\n\nfor s in (0.5, 2.0, 8.0):\n    print(s, round(rate(s), 1), round(rate(s, km=4), 1))',
        'python'
      ),
      section('Problem 4 — Remove the ATP'),
      prose(
        'An inhibitor stops ATP production in a gut cell. Put the consequences in order and explain the delay.'
      ),
      subsection('Solution'),
      steps(
        'The sodium–potassium pump slows as ATP runs out.',
        'Sodium slowly accumulates inside the cell.',
        'The sodium gradient weakens.',
        'Sodium-dependent glucose uptake falls.'
      ),
      prose(
        'The gradient is a store of energy, so uptake continues for a while. Oxygen still diffuses without a protein; its net entry changes only because the cell consumes less.'
      )
    ]
  });
  const signalling = createPage(project, {
    title: 'Signalling and the cell cycle — one-page map',
    description: 'How a growth signal at the membrane becomes a decision to divide.',
    blocks: [
      heading('From growth factor to S phase'),
      prose(
        'Signalling and the cell cycle are taught in different weeks, but one pathway joins them. A growth factor outside the cell ends as a change in Cdk activity inside the nucleus.'
      ),
      steps(
        'The growth factor brings two **receptor tyrosine kinases** together.',
        'They phosphorylate each other; Grb2 and Sos bind.',
        'Ras exchanges GDP for GTP.',
        'Raf, MEK and ERK are activated in sequence.',
        'ERK raises the transcription of cyclin D.',
        'Cyclin D–Cdk4/6 phosphorylates Rb, which releases E2F.',
        'E2F switches on the genes for S phase.'
      ),
      section('Where it breaks in cancer'),
      table([
        ['Protein', 'Normal role', 'Typical change', 'Effect'],
        ['Ras', 'Switch', 'Cannot hydrolyse GTP', 'Signal without a ligand'],
        ['Cyclin D', 'Activates Cdk4/6', 'Overproduced', 'Rb is phosphorylated too easily'],
        ['Rb', 'Holds E2F', 'Lost', 'No brake at G₁/S'],
        ['p53', 'Responds to damage', 'Lost', 'Damaged cells keep dividing']
      ]),
      prose(
        'The first two are **oncogenes**: one altered copy can be enough. The last two are **tumour suppressors**: usually both copies must be lost.'
      )
    ]
  });

  return { review, workbook, signalling };
}
