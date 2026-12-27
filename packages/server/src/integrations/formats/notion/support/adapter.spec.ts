import { expect, test } from 'vite-plus/test';

import { archive, exportFile } from '../../../../../test/testing/export-fixtures.ts';
import { notionProvider } from './adapter.ts';

const a = '0123456789abcdef0123456789abcdef';

const b = 'fedcba9876543210fedcba9876543210';

const plan = (entries: Parameters<typeof archive>[0]) =>
  notionProvider.capabilities.import!.plan({ files: [exportFile('Export.zip', archive(entries))] });

test('imports pages under readable names and keeps their links and images connected', () => {
  const result = plan({
    'Export-Part-1.zip': archive({
      [`Biology ${a}.md`]: `# Biology: year 1\n\nSee [Cells (draft)](Biology%20${a}/Cells%20(draft)%20${b}.md).\n\n![Cell](Biology%20${a}/cell.png)`,
      [`Biology ${a}/Cells (draft) ${b}.md`]: '# Cells (draft)\n\nThe unit of life.',
      [`Biology ${a}/cell.png`]: 'image'
    })
  });

  expect(result.warnings).toEqual([]);
  expect(result.notes).toMatchObject([
    {
      key: 'Biology.md',
      title: 'Biology: year 1',
      attachments: ['Biology/cell.png'],
      links: [{ target: 'Biology/Cells (draft).md', label: 'Cells (draft)' }]
    },
    { key: 'Biology/Cells (draft).md', title: 'Cells (draft)', text: 'The unit of life.' }
  ]);
  expect(result.files.map((file) => file.path).toSorted()).toEqual([
    'Biology.md',
    'Biology/Cells (draft).md',
    'Biology/cell.png'
  ]);
});

test('keeps the identifier on a page whose readable name is already taken', () => {
  const result = plan({ [`Notes ${a}.md`]: '# Notes\n\nOne', [`Notes ${b}.md`]: '# Notes\n\nTwo' });

  expect(result.notes.map(({ key, text }) => [key, text])).toEqual([
    ['Notes.md', 'One'],
    [`Notes ${b}.md`, 'Two']
  ]);
});

test('imports a database once, as a table of every row', () => {
  const result = plan({
    [`Exams ${a}.csv`]: 'Subject,Date\nHidden,1\n',
    [`Exams ${a}_all.csv`]: 'Subject,Notes\n"Cells, DNA","a | b\nc"\nMaths,\n',
    [`Home ${b}.md`]: `# Home\n\n[Exams](Exams%20${a}.csv)`
  });

  expect(result.warnings).toEqual([]);
  expect(result.notes).toMatchObject([
    {
      key: 'Exams.csv',
      title: 'Exams',
      text: '| Subject | Notes |\n| --- | --- |\n| Cells, DNA | a / b c |\n| Maths |  |'
    },
    { key: 'Home.md', links: [{ target: 'Exams.csv' }] }
  ]);
});
