import { expect, test } from 'vite-plus/test';

import { archive } from '../../../test/testing/export-fixtures.ts';
import { MAX_INTEGRATION_BYTES } from '../entities/integration-plan.entity.ts';
import { archiveFiles } from './archive.ts';

const input = (content: Uint8Array) => ({
  files: [{ path: 'Export.zip', content: content.toBase64() }]
});

test('unpacks an archive and the archives directly inside it, without system files', () => {
  const files = archiveFiles(
    input(
      archive({
        'A.md': 'a',
        '__MACOSX/A.md': 'x',
        'folder/.DS_Store': 'x',
        'Part-1.zip': archive({ 'B.md': 'b', 'C.zip': archive({ 'D.md': 'd' }) })
      })
    )
  );

  expect(files.map((file) => file.path)).toEqual(['A.md', 'B.md', 'C.zip']);
});

test('refuses an archive that unpacks past the transfer limit, even across nested archives', () => {
  const half = new Uint8Array(MAX_INTEGRATION_BYTES / 2 + 1);
  const nested = archive({ 'half.bin': half });

  expect(() => archiveFiles(input(archive({ '1.zip': nested, '2.zip': nested })))).toThrow(
    'Integration exceeds transfer limit'
  );
});

test('refuses unsafe entries, a file that is not an archive and more than one file', () => {
  expect(() => archiveFiles(input(archive({ '../A.md': 'a' })))).toThrow('Unsafe integration path');
  expect(() => archiveFiles(input(new TextEncoder().encode('# Not a zip')))).toThrow();
  expect(() =>
    archiveFiles({ files: [...input(archive({})).files, { path: 'B.zip', content: '' }] })
  ).toThrow('Expected one export file');
});
