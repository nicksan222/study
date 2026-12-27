import { expect, test } from 'vite-plus/test';

import { archive, exportFile } from '../../../../../test/testing/export-fixtures.ts';
import { googleKeepProvider } from './adapter.ts';

const plan = (entries: Record<string, unknown>) =>
  googleKeepProvider.capabilities.import!.plan({
    files: [
      exportFile(
        'takeout.zip',
        archive(
          Object.fromEntries(
            Object.entries(entries).map(([path, content]) => [
              path,
              typeof content === 'string' ? content : JSON.stringify(content)
            ])
          )
        )
      )
    ]
  });

test('imports notes and checklists with their links, labels and pictures', () => {
  const result = plan({
    'Takeout/archive_browser.html': '<html></html>',
    'Takeout/Keep/Labels.txt': 'Uni',
    'Takeout/Keep/Exam.json': {
      title: 'Exam',
      isTrashed: false,
      textContent: 'Read chapter 4 [[later]]',
      labels: [{ name: 'Uni work' }],
      annotations: [{ url: 'https://example.com/a_(b)', title: 'Guide [new]' }],
      attachments: [{ filePath: 'cell.jpeg', mimetype: 'image/jpeg' }]
    },
    'Takeout/Keep/Exam.html': '<html></html>',
    'Takeout/Keep/cell.jpg': 'image',
    'Takeout/Keep/2024-01-31T10_00_00.json': {
      title: '',
      isTrashed: false,
      listContent: [
        { text: 'Buy pens', isChecked: true },
        { text: 'Print notes', isChecked: false }
      ]
    },
    'Takeout/Keep/Old.json': { title: 'Old', isTrashed: true, textContent: 'gone' },
    'Takeout/Tasks/Tasks.json': { kind: 'tasks' }
  });

  expect(result.warnings).toEqual([]);
  expect(result.notes).toMatchObject([
    {
      key: 'Takeout/Keep/2024-01-31T10_00_00.md',
      title: 'Buy pens',
      text: '- [x] Buy pens\n- [ ] Print notes'
    },
    {
      key: 'Takeout/Keep/Exam.md',
      title: 'Exam',
      text: 'Read chapter 4 [[later]]\n\n[Guide new](https://example.com/a_%28b%29)\n\n#Uni-work',
      attachments: ['Takeout/Keep/cell.jpg']
    }
  ]);
  expect(result.files.map((file) => file.path)).toEqual([
    'Takeout/Keep/2024-01-31T10_00_00.md',
    'Takeout/Keep/Exam.md',
    'Takeout/Keep/cell.jpg'
  ]);
});

test('keeps a note that only holds a picture and reports a picture the export left out', () => {
  const result = plan({
    'Keep/Photo.json': {
      title: 'Whiteboard',
      isTrashed: false,
      attachments: [{ filePath: 'missing.png' }]
    }
  });

  expect(result.notes).toMatchObject([{ title: 'Whiteboard', text: 'Whiteboard' }]);
  expect(result.warnings).toEqual([
    { code: 'missing_attachment', path: 'Keep/Photo.md', target: 'missing.png' }
  ]);
});
