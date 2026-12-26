import { MAX_INTEGRATION_BYTES } from '@study/server/api';
import type { FolderFile } from '@study/ui';

const MAX_FILES = 10_000;

/** A chosen folder without its own name, which becomes the default import name. */
export async function folderExport(selection: readonly FolderFile[]) {
  const name = selection[0]?.path.split('/')[0];

  if (!name) throw new Error('Invalid folder selection');

  return {
    name,
    files: await encodeFiles(
      selection.map(({ path, file }) => ({ path: path.slice(name.length + 1), file }))
    )
  };
}

/** One export file, named without its extension. */
export async function fileExport(file: File) {
  return {
    name: file.name.replace(/\.[^.]+$/, '') || file.name,
    files: await encodeFiles([{ path: file.name, file }])
  };
}

/** Bounds memory before loading any content. */
async function encodeFiles(files: readonly FolderFile[]) {
  if (
    !files.length ||
    files.length > MAX_FILES ||
    files.reduce((size, { file }) => size + file.size, 0) > MAX_INTEGRATION_BYTES
  )
    throw new Error('Export exceeds transfer limit');

  const encoded: { path: string; content: string }[] = [];

  for (let offset = 0; offset < files.length; offset += 4) {
    const batch = await Promise.all(
      files.slice(offset, offset + 4).map(async ({ file, path }) => {
        const bytes = new Uint8Array(await file.arrayBuffer());

        if (bytes.length !== file.size) throw new Error('File changed during read');

        let binary = '';

        for (let start = 0; start < bytes.length; start += 8192)
          binary += String.fromCharCode(...bytes.subarray(start, start + 8192));

        return { path, content: btoa(binary) };
      })
    );

    encoded.push(...batch);
  }

  return encoded;
}
