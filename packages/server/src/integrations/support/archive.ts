/** Unpacks the archives that apps export, refusing to allocate past the transfer limit. */
import { unzipSync } from 'fflate';

import { MAX_INTEGRATION_BYTES } from '../entities/integration-plan.entity.ts';
import type { IntegrationInput } from '../entities/integration-plan.entity.ts';
import * as featureErrors from '../errors.ts';
import { integrationFiles } from './integration-files.ts';

type Entry = readonly [path: string, content: Uint8Array];

/** The bytes of the one file that a file-based import takes. */
export function exportBytes(input: IntegrationInput): Uint8Array {
  const files = [...integrationFiles(input).values()];

  if (files.length !== 1) throw featureErrors.invalidInput('Expected one export file');

  return Uint8Array.fromBase64(files[0]!.content);
}

function wanted(path: string) {
  return !path.split('/').some((part) => !part || part === '__MACOSX' || /^\.[^.]/.test(part));
}

function reader() {
  let size = 0;

  return (bytes: Uint8Array): Entry[] =>
    Object.entries(
      unzipSync(bytes, {
        filter(file) {
          if (!wanted(file.name)) return false;

          // The declared size is what gets allocated, so it bounds a hostile archive.
          size += file.compression ? file.originalSize : file.size;

          if (size > MAX_INTEGRATION_BYTES)
            throw featureErrors.invalidInput('Integration exceeds transfer limit');

          return true;
        }
      })
    );
}

/** Reads one level of nested archives too, because large exports arrive split into parts. */
export function archiveFiles(input: IntegrationInput) {
  const read = reader();
  const entries = read(exportBytes(input)).flatMap(([path, content]) =>
    /\.zip$/i.test(path) ? read(content) : [[path, content] as const]
  );

  return [
    ...integrationFiles({
      files: entries.map(([path, content]) => ({ path, content: content.toBase64() }))
    }).values()
  ];
}
