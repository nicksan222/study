/** Google Keep's Takeout archive: one JSON file per note, beside its pictures. */
import { z } from 'zod';

import type { IntegrationNote } from '../../../entities/integration-plan.entity.ts';
import type { IntegrationAdapter } from '../../../integration-provider.types.ts';
import { archiveFiles } from '../../../support/archive.ts';
import { noteText } from '../../../support/markdown-notes.ts';
import {
  checklistItem,
  hashtags,
  markdownLink,
  paragraphs,
  writtenFile
} from '../../../support/markdown-text.ts';
import { notePlan, noteTitle } from '../../../support/note-plan.ts';
import type { ReadNote } from '../../../support/note-plan.ts';

type File = ReturnType<typeof archiveFiles>[number];

const keepNoteSchema = z.object({
  isTrashed: z.boolean(),
  title: z.string().default(''),
  textContent: z.string().default(''),
  listContent: z.array(z.object({ text: z.string(), isChecked: z.boolean() })).default([]),
  labels: z.array(z.object({ name: z.string() })).default([]),
  annotations: z.array(z.object({ url: z.string(), title: z.string().default('') })).default([]),
  attachments: z.array(z.object({ filePath: z.string() })).default([])
});

type KeepNote = z.infer<typeof keepNoteSchema>;

/** A Takeout archive can hold other products, so a file is a note only when it reads as one. */
function keepNote(file: File): KeepNote | null {
  if (!/\.json$/i.test(file.path)) return null;

  try {
    const { data } = keepNoteSchema.safeParse(JSON.parse(noteText(file.content)));

    return data && !data.isTrashed ? data : null;
  } catch {
    return null;
  }
}

function readNote(path: string, note: KeepNote): ReadNote {
  const written = note.textContent || note.listContent.map((item) => item.text).join('\n');
  const body = paragraphs([
    note.textContent.replaceAll('\r\n', '\n').trim(),
    note.listContent.map((item) => checklistItem(item.text, item.isChecked)).join('\n'),
    note.annotations.map(({ title, url }) => markdownLink(title, url)).join('\n'),
    hashtags(note.labels.map((label) => label.name))
  ]);
  const title = noteTitle(note.title) || noteTitle(written.trim().split('\n')[0]!);

  return {
    key: path.replace(/json$/i, 'md'),
    title:
      title ||
      path
        .split('/')
        .at(-1)!
        .replace(/\.json$/i, ''),
    // A note can be nothing but a picture and a title.
    text:
      body || (note.attachments.length ? note.title.trim() || note.attachments[0]!.filePath : ''),
    metadata: null
  };
}

/** Takeout names a picture `.jpeg` in the note and may write it as `.jpg`. */
function picture(note: string, name: string, files: ReadonlySet<string>) {
  const path = [...note.split('/').slice(0, -1), name].join('/');

  return [path, path.replace(/\.jpeg$/i, '.jpg')].find((candidate) => files.has(candidate));
}

export const googleKeepProvider: IntegrationAdapter = {
  id: 'google-keep',
  capabilities: {
    import: {
      source: { kind: 'file', extension: '.zip' },
      plan(input) {
        const exported = archiveFiles(input).toSorted((a, b) => a.path.localeCompare(b.path, 'en'));
        const paths = new Set(exported.map((file) => file.path));
        const pictures = new Map<
          string,
          Pick<IntegrationNote, 'attachments'> & { missing: string[] }
        >();
        const notes = exported.flatMap((file) => {
          const kept = keepNote(file);

          if (!kept) return [];

          const note = readNote(file.path, kept);
          const found = kept.attachments.map(({ filePath }) => ({
            filePath,
            path: picture(file.path, filePath, paths)
          }));

          pictures.set(note.key, {
            attachments: found.flatMap(({ path }) => path ?? []),
            missing: found.filter(({ path }) => !path).map(({ filePath }) => filePath)
          });

          return [note];
        });
        const attached = new Set([...pictures.values()].flatMap((entry) => entry.attachments));

        return notePlan({
          notes,
          files: [...notes.map(writtenFile), ...exported.filter((file) => attached.has(file.path))],
          references(note) {
            const { attachments, missing } = pictures.get(note.key)!;

            return {
              links: [],
              attachments,
              warnings: missing.map((target) => ({
                code: 'missing_attachment',
                path: note.key,
                target
              }))
            };
          }
        });
      }
    }
  }
};
