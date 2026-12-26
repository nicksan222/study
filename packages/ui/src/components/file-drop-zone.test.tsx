import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vite-plus/test';

import { FolderDropZone } from './file-drop-zone';
import type { FolderFile } from './file-drop-zone';

const paths = (files: FolderFile[]) => files.map(({ path }) => path);

function chooseFolder() {
  const { promise, resolve } = Promise.withResolvers<FolderFile[]>();
  const { container } = render(<FolderDropZone label="Choose a folder" onFolder={resolve} />);

  return { container, chosen: promise };
}

const file = (path: string) =>
  Object.defineProperty(new File(['text'], path.split('/').at(-1)!), 'webkitRelativePath', {
    value: path
  });

test('a picked folder leaves out its hidden files and folders', async () => {
  const { container, chosen } = chooseFolder();

  fireEvent.change(container.querySelector('input')!, {
    target: { files: [file('Vault/Note.md'), file('Vault/.trash/Old.md'), file('Vault/.DS_Store')] }
  });
  expect(paths(await chosen)).toEqual(['Vault/Note.md']);
});

const fileEntry = (name: string) => ({
  name,
  isFile: true,
  file: (resolve: (file: File) => void) => resolve(new File(['text'], name))
});

/** Hands its entries out one at a time, as a browser does in batches for a large folder. */
const folderEntry = (name: string, ...entries: { name: string }[]) => ({
  name,
  isDirectory: true,
  createReader: () => {
    const left = [...entries];

    return { readEntries: (resolve: (batch: unknown[]) => void) => resolve(left.splice(0, 1)) };
  }
});

test('a dropped folder is read to its end without opening its hidden folders', async () => {
  const { chosen } = chooseFolder();
  const hidden = {
    name: '.obsidian',
    isDirectory: true,
    createReader: () => {
      throw new Error('A hidden folder was opened.');
    }
  };
  const vault = folderEntry(
    'Vault',
    hidden,
    fileEntry('Note.md'),
    folderEntry('Biology', fileEntry('Cells.md'), fileEntry('Enzymes.md'))
  );

  fireEvent.drop(screen.getByRole('button', { name: 'Choose a folder' }), {
    dataTransfer: { types: ['Files'], items: [{ webkitGetAsEntry: () => vault }], files: [] }
  });
  expect(paths(await chosen)).toEqual([
    'Vault/Note.md',
    'Vault/Biology/Cells.md',
    'Vault/Biology/Enzymes.md'
  ]);
});
