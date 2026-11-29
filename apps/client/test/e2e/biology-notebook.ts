import { plainBlock } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import type { test } from '@study/testing';

const respiration = [
  '## Lecture 7: from glucose to ATP',
  '### Glycolysis',
  'Happens in the **cytoplasm** and needs *no oxygen*. Keep `netATP` in the summary.',
  '- Investment phase: 2 ATP spent\n- Payoff phase: 4 ATP and 2 NADH made',
  '1. Glucose is phosphorylated\n2. It is split into two G3P\n3. Each G3P becomes pyruvate',
  '> Net yield of glycolysis: 2 ATP and 2 NADH per glucose.',
  '### Where each stage happens',
  '[Lecture reference](https://example.invalid/lecture-7)',
  '| Stage | Location | ATP made |\n| --- | --- | --- |\n' +
    '| Glycolysis | Cytoplasm | 2 |\n| Krebs cycle | Mitochondrial matrix | 2 |\n' +
    '| Electron transport chain | Inner membrane | 26 to 28 |'
].join('\n\n');

const hour = 3_600_000;

const neighbours = [
  ['Membrane transport', 'Passive vs active transport', 72 * hour],
  ['Enzyme kinetics', 'Km is the substrate level at half of Vmax', 24 * hour],
  ['Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle in the matrix', 2 * hour]
] as const;

const sections = [
  [
    'Glycolysis splits one glucose into two pyruvate in the cytoplasm. It does not need oxygen and nets two ATP and two NADH.',
    'Glycolysis overview'
  ],
  [
    'Aerobic respiration yields roughly 30–32 ATP per glucose once the electron transport chain is counted.',
    'ATP yield'
  ],
  ['Why does the yield differ between textbooks? Check the shuttle systems.', 'Open question']
] as const;

const extracted = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

/**
 * Seeds the notes boards' Biology subject. The opened "Cellular respiration" note links a
 * lecture and, unless a plain body replaces it, carries the structured lecture and named sections.
 */
export async function seedBiology(
  { rpc, study }: Pick<test.browser.Context, 'rpc' | 'study'>,
  body?: string
) {
  study.notes.connectAccount();
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));
  let opened: { readonly id: NoteId } | undefined;

  for (const [title, text, age] of [
    ...neighbours,
    ['Cellular respiration', body ?? respiration, 0] as const
  ]) {
    opened = await rpc.backdate(age, async () => {
      const note = await rpc.runPromise(
        rpc.client['notes.createUntitledNote']({
          project: project.id,
          initialMessage: { text, notebookBody: true }
        })
      );

      await rpc.runPromise(rpc.client['notes.renameNote']({ id: note.id, title }));

      return note;
    });
  }

  if (!opened) throw new Error('Biology has no notes');

  for (const [text, title] of body === undefined ? sections : []) {
    const pending = study.notes.capture(text, title);

    await rpc.runPromise(rpc.client['notes.postMessage']({ noteId: opened.id, text }));
    await pending.naming.called;
    pending.naming.release();
  }

  await rpc.runPromise(
    rpc.client['pages.create']({
      createKey: crypto.randomUUID(),
      projectId: project.id,
      noteId: opened.id,
      title: 'Lecture 7.pdf',
      document: {
        blocks: [
          plainBlock('paragraph', 'Glycolysis, the Krebs cycle and the electron transport chain.', {
            type: 'authored'
          })
        ],
        meta: extracted
      },
      inputs: [],
      citations: []
    })
  );

  return { noteId: opened.id, path: `/notes/${opened.id}?project=${project.id}` };
}
