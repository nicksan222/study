import { test } from 'vite-plus/test';

import { fileExport, folderExport } from './files';

function markdown(name: string) {
  const file = new File(['# Cells'], name);

  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new TextEncoder().encode('# Cells').buffer
  });

  return file;
}

test('names a folder export after its root and strips only that root', async ({ expect }) => {
  expect(
    await folderExport([{ path: 'Biology/Notes/Biology/Cells.md', file: markdown('Cells.md') }])
  ).toEqual({
    name: 'Biology',
    files: [{ path: 'Notes/Biology/Cells.md', content: 'IyBDZWxscw==' }]
  });
});

test('names a file export without its extension', async ({ expect }) => {
  expect(await fileExport(markdown('Year 2. Biology.enex'))).toEqual({
    name: 'Year 2. Biology',
    files: [{ path: 'Year 2. Biology.enex', content: 'IyBDZWxscw==' }]
  });
});
