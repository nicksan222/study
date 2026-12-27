/** Evernote's `.enex` export: one XML file holding a notebook's notes and their files. */
import { md5 } from '@noble/hashes/legacy.js';
import { load } from 'cheerio';

import * as featureErrors from '../../../errors.ts';
import type { IntegrationAdapter } from '../../../integration-provider.types.ts';
import { exportBytes } from '../../../support/archive.ts';
import {
  checklistItem,
  hashtags,
  paragraphs,
  writtenFile
} from '../../../support/markdown-text.ts';
import { notePlan, noteTitle } from '../../../support/note-plan.ts';
import type { ReadNote } from '../../../support/note-plan.ts';
import { enmlMarkdown } from './enml.ts';

type Resource = { hash: string; path: string; content: string };

/** A title as a file name that every system accepts and that cannot leave its folder. */
function safeName(value: string) {
  return (
    value
      .replaceAll(/[/\\:*?"<>|\p{Cc}]/gu, '-')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .trim() || 'Untitled'
  );
}

/** Keeps every name distinct without depending on the order that Evernote wrote the notes in. */
function distinctNames() {
  const taken = new Set<string>();

  return (stem: string, detail: string, extension = '') => {
    const names = [stem, ...(detail ? [`${stem} (${detail})`] : [])];
    const base = names.at(-1)!;
    let name = names.find((candidate) => !taken.has(`${candidate}${extension}`));

    for (let count = 2; !name; count += 1)
      if (!taken.has(`${base} ${count}${extension}`)) name = `${base} ${count}`;

    taken.add(`${name}${extension}`);

    return `${name}${extension}`;
  };
}

function parseExport(bytes: Uint8Array) {
  const $ = load(new TextDecoder().decode(bytes), { xml: true });
  const root = $('en-export');

  if (!root.length) throw featureErrors.invalidInput('Not an Evernote export');

  return root
    .children('note')
    .toArray()
    .map((element) => {
      const note = $(element);
      const text = (selector: string) => note.children(selector).first().text();

      return {
        title: noteTitle(text('title')) || 'Untitled',
        created: text('created').trim(),
        content: text('content'),
        tags: note
          .children('tag')
          .toArray()
          .map((tag) => $(tag).text()),
        tasks: note
          .children('task')
          .toArray()
          .map((task) => ({
            title: $(task).children('title').text(),
            done: $(task).children('taskStatus').text() === 'completed'
          })),
        resources: note
          .children('resource')
          .toArray()
          .map((resource) => ({
            content: $(resource).children('data').text().replaceAll(/\s+/g, ''),
            mime: $(resource).children('mime').text().trim(),
            name: $(resource).find('resource-attributes > file-name').text().trim()
          }))
          .filter((resource) => resource.content)
      };
    })
    .toSorted((a, b) => a.created.localeCompare(b.created, 'en'));
}

type ExportedNote = ReturnType<typeof parseExport>[number];

function readResources(folder: string, resources: ExportedNote['resources']): Resource[] {
  const distinct = distinctNames();

  return resources.map(({ content, mime, name }) => {
    const hash = md5(Uint8Array.fromBase64(content)).toHex();
    const [, stem = hash, extension = `.${mime.split('/').at(-1)?.split('+')[0] || 'bin'}`] =
      /^(.+?)(\.[^.]+)$/.exec(name) ?? [];

    return { hash, content, path: `${folder}/${distinct(safeName(stem), '', extension)}` };
  });
}

function readNote(key: string, note: ExportedNote, resources: readonly Resource[]): ReadNote {
  const body = enmlMarkdown(note.content, {
    mediaName: (hash) =>
      resources
        .find((resource) => resource.hash === hash)
        ?.path.split('/')
        .at(-1) ?? ''
  });
  const tasks = note.tasks.map((task) => checklistItem(task.title, task.done)).join('\n');

  return {
    key,
    title: note.title,
    text: paragraphs([body, tasks, hashtags(note.tags)]),
    metadata: null
  };
}

export const evernoteProvider: IntegrationAdapter = {
  id: 'evernote',
  capabilities: {
    import: {
      source: { kind: 'file', extension: '.enex' },
      plan(input) {
        const distinct = distinctNames();
        const read = parseExport(exportBytes(input)).map((note) => {
          const key = distinct(safeName(note.title), note.created, '.md');
          const resources = readResources(key.replace(/\.md$/, ''), note.resources);

          return { note: readNote(key, note, resources), resources };
        });
        const attachments = new Map(
          read.map(({ note, resources }) => [note.key, resources.map(({ path }) => path)])
        );

        return notePlan({
          notes: read.map(({ note }) => note),
          files: read.flatMap(({ note, resources }) => [
            writtenFile(note),
            ...resources.map(({ path, content }) => ({ path, content }))
          ]),
          references: (note) => ({
            links: [],
            attachments: attachments.get(note.key)!,
            warnings: []
          })
        });
      }
    }
  }
};
