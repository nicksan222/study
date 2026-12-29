import type { MaterialId, PageId, SourceId } from '@study/server/api';

import { noteBodies } from '#tooling/seed/builders/content';
import { createNote } from '#tooling/seed/harnesses/index';
import type { Created, ProjectHarness } from '#tooling/seed/harnesses/index';

const body = noteBodies(new URL('../../files/notes/biology/', import.meta.url));

type BiologyLinks = Record<'cell' | 'transport' | 'diagram', Created<SourceId>> &
  Record<'review' | 'workbook' | 'signalling', Created<PageId>> &
  Record<'cards' | 'quiz' | 'enzymes', Created<MaterialId>>;

export function createBiologyNotes(project: ProjectHarness, links: BiologyLinks) {
  createNote(project, {
    title: 'Protein trafficking',
    daysAgo: 14,
    body: body('protein-trafficking'),
    chat: [
      [
        'I wrote that a secreted protein only crosses one membrane. My friend says three: ER, Golgi and plasma membrane. Who is right?',
        'You are. The protein crosses a lipid bilayer **once**, through the translocon into the ER lumen.\n\nAfter that it is always inside a membrane-bound space:\n\n1. A vesicle buds from the ER *with the protein inside it*.\n2. The vesicle fuses with the Golgi, and the two interiors join.\n3. The secretory vesicle fuses with the plasma membrane, and its interior opens to the outside.\n\nYour friend is counting the compartments it visits, not the bilayers it crosses.'
      ],
      [
        'So what about the I-cell question in my to-do list?',
        'In I-cell disease the enzyme that adds **mannose 6-phosphate** is defective. Lysosomal enzymes reach the Golgi normally, but the sorting receptors have nothing to recognise.\n\nThey follow the default route and are **secreted**. Lysosomes therefore lack their enzymes, undigested material builds up, and the enzymes can be found in the blood.\n\nIt is a useful exam example because it shows that sorting depends on a signal.'
      ],
      [
        'Give me one question to check I understood',
        'A protein has both a signal sequence and a KDEL sequence at its C-terminus. Where will you find it at steady state, and what would happen if you deleted KDEL?\n\nTry to name the vesicle coat involved.'
      ]
    ],
    sources: [links.cell],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Membrane gradients',
    daysAgo: 13,
    body: body('membrane-gradients'),
    chat: [
      [
        'Why is K+ "nearly balanced" if the concentration difference is 28 times?',
        'Because the voltage pulls the other way. K⁺ is pushed **out** by its concentration gradient and pulled **in** by the negative interior.\n\nThe two would cancel at $E_K \\approx -89$ mV. The cell is at −70 mV, so only about 19 mV of net drive is left:\n\n$$\nV_m - E_K = -70 - (-89) = +19\\ \\text{mV}\n$$\n\nFor Na⁺ both forces point inward, which gives $-70 - 67 = -137$ mV. That is why your table says "strongly".'
      ]
    ],
    sources: [links.transport, links.diagram],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Osmosis lab',
    daysAgo: 12,
    body: body('osmosis-lab'),
    chat: [
      [
        'Can you check my water potential calculation?',
        'The method and the result are right.\n\n- Interpolation: $0.2 + 0.2 \\times 4.8/8.8 = 0.309$, so 0.31 mol/L.\n- $\\Psi_s = -(0.31)(0.00831)(293) = -0.755$ MPa.\n\nTwo improvements for the report:\n\n1. State that the solution is open to the air, so its pressure potential is zero. That is why $\\Psi = \\Psi_s$.\n2. Give the result as **about −0.75 MPa**. Three cylinders per point do not support more digits.'
      ],
      [
        'Should I throw away the light 0.4 cylinder?',
        'Not because it is inconvenient. Remove a value only for a reason you can document, such as a cylinder that broke or was cut to the wrong length.\n\nOtherwise keep it, show all three points on the graph and report the zero crossing with and without it. If the conclusion barely moves, that is a stronger result than a tidy table.'
      ]
    ],
    sources: [links.diagram, links.transport],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'ATP synthesis',
    daysAgo: 11,
    body: body('atp-synthesis'),
    sources: [links.cell],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Cell cycle checkpoints',
    daysAgo: 10,
    body: body('cell-cycle-checkpoints'),
    chat: [
      [
        'Quiz me on the spindle checkpoint, one question at a time',
        'A cell has 46 chromosomes, and 45 of them are correctly attached to both poles. One sister kinetochore is still free.\n\nDoes anaphase begin? Explain which complex is inactive and what stays intact as a result.'
      ],
      [
        'No, because Mad2 blocks the APC so securin is not destroyed and separase cannot cut cohesin',
        'Correct, and in the right causal order. One detail to add: the APC/C also targets **cyclin B**, so the cell keeps its high Cdk1 activity and stays in mitosis.\n\nNext question: taxol *stabilises* microtubules, while colchicine prevents them from forming. Why do both arrest the cell at the same point?'
      ]
    ],
    sources: [links.cell],
    pages: [links.signalling],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Enzyme kinetics',
    daysAgo: 9,
    body: body('enzyme-kinetics'),
    sources: [links.cell],
    pages: [links.workbook],
    materials: [links.enzymes]
  });
  createNote(project, {
    title: 'Signalling pathways',
    daysAgo: 8,
    body: body('signalling-pathways'),
    chat: [
      [
        'Explain why the same cAMP does different things in liver and heart',
        'cAMP carries no instruction of its own. In both cells it activates **PKA**; what differs is which proteins PKA can reach.\n\n| Cell | PKA phosphorylates | Result |\n| --- | --- | --- |\n| Liver | phosphorylase kinase, glycogen synthase | glycogen is broken down |\n| Heart muscle | calcium channels, phospholamban | stronger, faster contraction |\n\nThis is what your seminar note means by "the cell’s own set of proteins decides".'
      ]
    ],
    sources: [links.cell],
    pages: [links.signalling],
    materials: [links.enzymes]
  });
  createNote(project, {
    title: 'Microscopy planning',
    daysAgo: 7,
    body: body('microscopy-planning'),
    sources: [links.cell],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Transport practice',
    daysAgo: 6,
    body: body('transport-practice'),
    sources: [links.diagram, links.transport],
    pages: [links.workbook, links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Exam synthesis',
    daysAgo: 5,
    body: body('exam-synthesis'),
    chat: [
      [
        'I have two hours tonight. What should I do first?',
        'Your notes and the last quiz point to the same weak area: telling **direct** from **indirect** use of ATP.\n\n1. **20 min**: redo problems 1 and 2 in *Transport practice* without looking.\n2. **35 min**: draw the insulin answer from memory, then mark every missing "because".\n3. **10 min**: break.\n4. **40 min**: one timed long question from past paper A.\n5. **15 min**: write down only the mistakes.\n\nLeave signalling for tomorrow. You have given yourself two days for it.'
      ]
    ],
    sources: [links.cell, links.transport],
    pages: [links.review, links.signalling],
    materials: [links.cards, links.quiz]
  });
}
