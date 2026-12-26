import { expect, test } from 'vite-plus/test';

import { exportFile } from '../../../../../test/testing/export-fixtures.ts';
import { logseqProvider } from './adapter.ts';

const plan = (entries: Record<string, string>) =>
  logseqProvider.capabilities.import!.plan({
    files: Object.entries(entries).map(([path, content]) => exportFile(path, content))
  });

test('imports pages and journals, linking them by the names Logseq shows', () => {
  const result = plan({
    'journals/2024_01_31.md': '- Read [[Biology/Cells]] and [[Not written yet]]',
    'pages/Biology___Cells.md':
      'title:: Biology/Cells\ntags:: science\n\n- Cell\n  id:: 65b9\n  collapsed:: true\n- ![cell](../assets/cell.png) on [[jan 31st, 2024]]',
    'assets/cell.png': 'image',
    'logseq/config.edn': '{}',
    'logseq/bak/pages/Old.md': 'old'
  });

  expect(result.warnings).toEqual([]);
  expect(result.notes).toMatchObject([
    {
      key: 'journals/2024_01_31.md',
      title: 'Jan 31st, 2024',
      links: [{ target: 'pages/Biology___Cells.md', label: 'Biology/Cells' }]
    },
    {
      key: 'pages/Biology___Cells.md',
      title: 'Biology/Cells',
      text: '**tags:** science\n\n- Cell\n- ![cell](../assets/cell.png) on [[jan 31st, 2024]]',
      attachments: ['assets/cell.png'],
      links: [{ target: 'journals/2024_01_31.md' }]
    }
  ]);
});

test('names pages from encoded file names and still reports files it cannot read', () => {
  const result = plan({
    'pages/Maths%2FSets.md': '- A set',
    'pages/Outline.org': '* Org',
    'journals/2024_03_11.md': '- Eleven',
    'journals/2024_03_22.md': '- Twenty-two'
  });

  expect(result.notes.map((note) => note.title)).toEqual([
    'Mar 11th, 2024',
    'Mar 22nd, 2024',
    'Maths/Sets'
  ]);
  expect(result.warnings).toEqual([
    { code: 'unsupported_file', path: 'pages/Outline.org', target: null }
  ]);
});

test('turns task markers into a checklist and page properties into readable lines', () => {
  const [note] = plan({
    'pages/Tasks.md':
      'tags:: chem, [[Acids]]\nalias:: Jobs\n\n- Rates\n\t- DONE first order\n\t  id:: 65b9\n\t- TODO [#A] second order\n\t- LATER third\n\t  SCHEDULED: <2024-01-31 Wed>\n- TODOS stay as written\n```\n- TODO in code\nkey:: value\n```'
  }).notes;

  expect(note!.text).toBe(
    '**tags:** chem, [[Acids]]\n**alias:** Jobs\n\n- Rates\n\t- [x] first order\n\t- [ ] [#A] second order\n\t- [ ] third\n\t  SCHEDULED: <2024-01-31 Wed>\n- TODOS stay as written\n```\n- TODO in code\nkey:: value\n```'
  );
});
