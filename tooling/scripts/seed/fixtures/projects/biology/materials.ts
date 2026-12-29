import {
  choice,
  fillBlank,
  matching,
  multipleChoice,
  openQuestion,
  ordering,
  trueFalse
} from '#tooling/seed/builders/quiz';
import { createFlashcards, createQuiz } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createBiologyMaterials(project: ProjectHarness) {
  const cards = createFlashcards(
    project,
    'Cell Biology — key concepts',
    [
      [
        'Where does translation begin?',
        'On ribosomes in the cytosol; a signal sequence can direct the complex to the rough endoplasmic reticulum.'
      ],
      [
        'What does the Golgi apparatus do?',
        'It modifies, sorts, and packages proteins and lipids for delivery.'
      ],
      [
        'What drives simple diffusion?',
        'Random molecular motion produces net movement down a concentration gradient.'
      ],
      [
        'How does primary active transport differ?',
        'It couples transport against a gradient directly to an energy source such as ATP hydrolysis.'
      ],
      [
        'What does the signal recognition particle do?',
        'It binds the signal sequence, slows translation and docks the ribosome at the ER membrane.'
      ],
      [
        'COPI or COPII: which carries cargo from the ER to the Golgi?',
        'COPII. COPI works in the opposite direction and returns ER residents that carry a KDEL signal.'
      ],
      [
        'What does the sodium–potassium pump move per ATP?',
        'Three Na⁺ out and two K⁺ in, so each cycle moves one net positive charge out.'
      ],
      [
        'Why is sodium–glucose symport called secondary active transport?',
        'It uses the Na⁺ gradient, which the pump built with ATP. The symporter does not hydrolyse ATP itself.'
      ],
      [
        'What does Kₘ tell you?',
        'The substrate concentration at which the initial rate is half of Vmax. It does not depend on the amount of enzyme.'
      ],
      [
        'How does a competitive inhibitor change Kₘ and Vmax?',
        'Apparent Kₘ rises and Vmax stays the same, because enough substrate can outcompete it.'
      ],
      [
        'Inhibitor or uncoupler: which one makes oxygen use rise?',
        'The uncoupler. It lets protons back across the membrane, so electron transport runs without resistance.'
      ],
      [
        'What activates PKA?',
        'cAMP. It binds the regulatory subunits, which release the catalytic subunits.'
      ],
      [
        'What does the spindle assembly checkpoint wait for?',
        'Every kinetochore must be attached to the spindle before sister chromatids separate.'
      ],
      [
        'What does p21 do after DNA damage?',
        'p53 raises its transcription; p21 inhibits Cdk2 and stops the cell before S phase.'
      ]
    ],
    [
      {
        daysAgo: 13,
        ratings: ['good', 'good', 'easy', 'hard', 'again', 'again', 'good', 'hard']
      },
      {
        daysAgo: 10,
        ratings: ['good', 'good', 'easy', 'good', 'good', 'hard', 'good', 'good', 'hard', 'again']
      },
      {
        daysAgo: 5,
        ratings: [
          'good',
          'easy',
          'good',
          'good',
          'good',
          'again',
          'easy',
          'good',
          'good',
          'good',
          'hard'
        ]
      },
      {
        daysAgo: 1,
        ratings: ['easy', 'good', 'good', 'good', 'hard', 'good', 'good', 'good', 'good', 'hard']
      }
    ]
  );
  const quiz = createQuiz(
    project,
    'Cell Biology — practice',
    [
      choice(
        'Which organelle sorts proteins for secretion?',
        'Golgi apparatus',
        ['Lysosome', 'Smooth endoplasmic reticulum', 'Nucleolus'],
        'The Golgi modifies and sorts cargo arriving from the endoplasmic reticulum.'
      ),
      choice(
        'Which process directly requires ATP?',
        'Sodium–potassium pump',
        [
          'Simple diffusion of oxygen',
          'Glucose entry through GLUT1',
          'Sodium-dependent glucose symport'
        ],
        'The pump hydrolyses ATP to maintain sodium and potassium gradients. The symporter uses the sodium gradient instead.'
      ),
      ordering(
        'Put the stages of protein secretion in order.',
        [
          'Translation starts on a cytosolic ribosome',
          'SRP docks the complex at the ER',
          'The protein folds in the ER lumen',
          'COPII vesicles reach the Golgi',
          'A secretory vesicle fuses with the plasma membrane'
        ],
        'The protein enters the ER during translation; every later step uses vesicles.'
      ),
      matching(
        'Match each treatment with its effect on mitochondria.',
        [
          ['Cyanide', 'Blocks electron transfer to oxygen'],
          ['Oligomycin', 'Blocks proton flow through ATP synthase'],
          ['DNP', 'Carries protons across the inner membrane']
        ],
        'All three lower ATP, but only DNP raises oxygen consumption.'
      ),
      multipleChoice(
        'Which events switch off a signal that started at a G-protein-coupled receptor?',
        ['Gα hydrolyses its GTP', 'Phosphodiesterase breaks down cAMP'],
        ['Adenylyl cyclase makes cAMP', 'Gα binds GTP'],
        'GTP hydrolysis stops the G protein and phosphodiesterase removes the second messenger.'
      ),
      trueFalse(
        'A secreted protein crosses a lipid bilayer again when it moves from the ER to the Golgi.',
        false,
        'It travels inside a vesicle. The only crossing is through the translocon, into the ER.'
      ),
      fillBlank(
        'At a substrate concentration equal to Kₘ, the initial rate is ____ of Vmax.',
        'half',
        'Substituting [S] = Kₘ into the Michaelis–Menten equation gives Vmax/2.'
      ),
      openQuestion(
        'Trace a secreted protein from translation to export.',
        'Ribosome, rough ER, transport vesicles, Golgi and secretory vesicles connect synthesis to release.',
        'Identify the role of each compartment and the transport steps.'
      )
    ],
    [
      {
        daysAgo: 9,
        minutes: 14,
        answers: [
          'correct',
          { chose: ['Sodium-dependent glucose symport'] },
          'correct',
          'correct',
          { chose: ['Gα hydrolyses its GTP'] },
          { chose: ['true'] },
          'correct',
          {
            wrote:
              'It is made on the rough ER, goes to the Golgi where it is packed and then leaves the cell in a vesicle.',
            score: 0.6,
            feedback:
              'The route is right. Start with the cytosolic ribosome and the signal sequence, and say what the ER does before the protein moves on.'
          }
        ]
      },
      {
        daysAgo: 3,
        minutes: 11,
        answers: [
          'correct',
          'correct',
          'correct',
          'correct',
          { chose: ['Gα hydrolyses its GTP'] },
          'correct',
          'correct',
          {
            wrote:
              'Translation starts on a cytosolic ribosome. The signal sequence brings it to the rough ER, where it folds and is checked. Vesicles take it to the Golgi, which modifies and sorts it, and a secretory vesicle fuses with the plasma membrane.',
            score: 1,
            feedback: 'Complete: you name each compartment, its role and the vesicles between them.'
          }
        ]
      }
    ]
  );
  const enzymes = createFlashcards(
    project,
    'Enzymes and signalling — quick recall',
    [
      ['What are the units of k_cat?', 's⁻¹: reactions per active site per second.'],
      [
        'Where do competitive inhibition lines meet on a Lineweaver–Burk plot?',
        'On the y-axis, because Vmax is unchanged.'
      ],
      [
        'Which two messengers does phospholipase C make from PIP₂?',
        'IP₃, which releases Ca²⁺ from the ER, and DAG, which helps activate PKC.'
      ],
      [
        'Why does a G12 mutation keep Ras active?',
        'It blocks GTP hydrolysis, even when a GAP is present, so Ras stays bound to GTP.'
      ],
      [
        'Why do steroid hormones act slowly?',
        'Their receptors change transcription, so the response needs new RNA and protein.'
      ],
      ['What is the initial rate at [S] = 9 Kₘ?', '90% of Vmax.']
    ],
    [{ daysAgo: 4, ratings: ['good', 'hard', 'again', 'good', 'good', 'easy'] }]
  );

  return { cards, quiz, enzymes };
}
