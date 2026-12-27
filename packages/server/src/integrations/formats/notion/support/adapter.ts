/** Notion's "Markdown & CSV" export: a possibly nested archive of pages and databases. */
import { parse } from 'csv-parse/browser/esm/sync';

import type { IntegrationPlan } from '../../../entities/integration-plan.entity.ts';
import type { IntegrationAdapter } from '../../../integration-provider.types.ts';
import { archiveFiles } from '../../../support/archive.ts';
import { fileStem, markdownNote, markdownPlan, noteText } from '../../../support/markdown-notes.ts';
import { markdownTable } from '../../../support/markdown-text.ts';
import { noteTitle } from '../../../support/note-plan.ts';
import type { ReadNote } from '../../../support/note-plan.ts';

type File = ReturnType<typeof archiveFiles>[number];

const identifier = / [0-9a-f]{32}(?=\.[^./]+$|$)/;

function page(file: File): ReadNote {
  const note = markdownNote(file);
  const heading = /^# (.+)(?:\n|$)/.exec(note.text);

  return heading
    ? {
        ...note,
        title: noteTitle(heading[1]!) || note.title,
        text: note.text.slice(heading[0].length).trim()
      }
    : { ...note, title: readableName(note.title) };
}

function database(file: File): ReadNote {
  const rows: string[][] = parse(noteText(file.content), {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true
  });

  return {
    key: file.path,
    title: noteTitle(readableName(fileStem(file.path))),
    text: rows.length ? markdownTable(rows) : '',
    metadata: null
  };
}

function read(file: File) {
  if (/\.md$/i.test(file.path)) return page(file);

  return /\.csv$/i.test(file.path) ? database(file) : null;
}

function readableName(name: string) {
  return name.replace(identifier, '') || name;
}

/** A database exports as its default view and, beside it, every row; pages link to the view. */
function completeDatabases(files: readonly File[]) {
  const complete = new Map(
    files
      .filter((file) => /_all\.csv$/i.test(file.path))
      .map((file) => [file.path.replace(/_all(?=\.csv$)/i, ''), file.content])
  );

  return [
    ...files.filter((file) => !/_all\.csv$/i.test(file.path) && !complete.has(file.path)),
    ...[...complete].map(([path, content]) => ({ path, content }))
  ];
}

/** Drops Notion's identifiers from paths, except where two files would end up with one name. */
function readablePaths(plan: IntegrationPlan) {
  const paths = new Map<string, string>();
  const taken = new Set<string>();

  for (const { path } of plan.files) {
    const readable = path.split('/').map(readableName).join('/');
    const chosen = taken.has(readable) ? path : readable;

    taken.add(chosen);
    paths.set(path, chosen);
  }

  return (path: string) => paths.get(path) ?? path;
}

export const notionProvider: IntegrationAdapter = {
  id: 'notion',
  capabilities: {
    import: {
      source: { kind: 'file', extension: '.zip' },
      plan(input) {
        const plan = markdownPlan(completeDatabases(archiveFiles(input)), { read });
        const readable = readablePaths(plan);

        return {
          notes: plan.notes.map((note) => ({
            ...note,
            key: readable(note.key),
            attachments: note.attachments.map(readable),
            links: note.links.map((link) => ({ ...link, target: readable(link.target) }))
          })),
          files: plan.files.map((file) => ({ ...file, path: readable(file.path) })),
          warnings: plan.warnings.map((warning) => ({ ...warning, path: readable(warning.path) }))
        };
      }
    }
  }
};
