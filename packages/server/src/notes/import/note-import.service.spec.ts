import { createTestApp, TestClock } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { NotesService } from '../notes.service.ts';
import { NoteImportService } from './note-import.service.ts';

const encode = (value: string) => new TextEncoder().encode(value);

const docx = () =>
  Bun.file(new URL('../../sources/decoders/fixtures/sample.docx', import.meta.url)).bytes();

const pages: Record<string, () => Response> = {
  'https://example.test/cells': () =>
    new Response(
      '<html><head><title>Cell biology</title></head><body><nav>Menu</nav><article><h1>Cell biology</h1><p>Cells are the <b>unit</b> of life.</p></article></body></html>',
      { headers: { 'content-type': 'text/html; charset=utf-8' } }
    ),
  'https://example.test/notes.md': () =>
    new Response('# Recap\n\n- one', { headers: { 'content-type': 'application/octet-stream' } }),
  'https://example.test/untitled': () =>
    new Response('<p>Only a paragraph.</p>', { headers: { 'content-type': 'text/html' } }),
  'https://example.test/photo': () =>
    new Response(new Uint8Array([0x89, 0x50]), { headers: { 'content-type': 'image/png' } })
};

const fetch = async (input: string | URL | Request) => {
  const url = input instanceof Request ? input.url : input.toString();

  return pages[url]?.() ?? new Response('missing', { status: 404 });
};

test('each format reads into a titled Markdown body', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000), fetch });
  const imports = app.get(NoteImportService);
  const file = (name: string, bytes: Uint8Array) => imports.read({ kind: 'file', name, bytes });

  expect(
    await file('Lab notes.TXT', encode('\uFEFF# Not a heading\r\n*kept* literally\r\n'))
  ).toStrictEqual({
    title: 'Lab notes',
    markdown: '\\# Not a heading\n\\*kept\\* literally'
  });
  expect(
    await file(
      'recap.md',
      encode(
        '---\ntitle: "Week 3: Mitosis"\ntags: [bio]\n---\n# Week 3: Mitosis\n\nPhases **in order**.\n'
      )
    )
  ).toStrictEqual({ title: 'Week 3: Mitosis', markdown: 'Phases **in order**.' });
  expect(
    await file('draft.markdown', encode('# Photosynthesis\n\nLight reactions.'))
  ).toStrictEqual({
    title: 'Photosynthesis',
    markdown: 'Light reactions.'
  });
  expect(await file('outline.md', encode('## Part one\n\nBody'))).toStrictEqual({
    title: 'outline',
    markdown: '## Part one\n\nBody'
  });
  expect(await file('sample.docx', await docx())).toMatchObject({
    markdown: expect.stringContaining('First paragraph')
  });
  expect(
    await file(
      'saved.html',
      encode(
        '<html><head><title>Saved page</title></head><body><p>Hello <i>there</i></p></body></html>'
      )
    )
  ).toStrictEqual({ title: 'Saved page', markdown: 'Hello *there*' });
});

test('web pages choose a format by media type, then by file name', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000), fetch });
  const imports = app.get(NoteImportService);
  const url = (address: string) => imports.read({ kind: 'url', url: address });

  expect(await url(' https://example.test/cells ')).toStrictEqual({
    title: 'Cell biology',
    markdown: 'Cells are the **unit** of life.'
  });
  expect(await url('https://example.test/notes.md')).toStrictEqual({
    title: 'Recap',
    markdown: '- one'
  });
  expect(await url('https://example.test/untitled')).toStrictEqual({
    title: null,
    markdown: 'Only a paragraph.'
  });
});

test('unsupported, empty, oversized and unreachable imports fail by kind', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000), fetch });
  const imports = app.get(NoteImportService);
  const file = (name: string, bytes: Uint8Array) => imports.read({ kind: 'file', name, bytes });

  await expect(file('scan.pdf', encode('%PDF'))).rejects.toMatchObject({
    kind: 'unsupported',
    reason: 'note_import.unsupported_format'
  });
  await expect(file('README', encode('text'))).rejects.toMatchObject({ kind: 'unsupported' });
  await expect(file('blank.txt', encode(' \n\n '))).rejects.toMatchObject({
    kind: 'invalid_input',
    reason: 'note_import.empty'
  });
  await expect(file('huge.txt', new Uint8Array(16 * 1024 * 1024 + 1))).rejects.toMatchObject({
    kind: 'invalid_input',
    reason: 'note_import.too_large'
  });
  await expect(
    imports.read({ kind: 'url', url: 'https://example.test/photo' })
  ).rejects.toMatchObject({
    kind: 'unsupported'
  });
  await expect(
    imports.read({ kind: 'url', url: 'https://example.test/gone' })
  ).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  await expect(
    imports.read({ kind: 'url', url: 'ftp://example.test/file.txt' })
  ).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});

test('imported notes keep their title, body and collection', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000), fetch });
  const notes = app.get(NotesService);
  const draft = await notes.createUntitledNote({});
  const imported = await notes.importNote({
    kind: 'file',
    name: 'recap.md',
    bytes: encode('# Mitosis\n\nPhases.')
  });

  expect(imported).toMatchObject({ title: 'Mitosis', titleSource: 'user' });
  expect(imported.id).not.toBe(draft.id);
  expect((await notes.body({ noteId: imported.id })).text).toBe('Phases.');

  const untitled = await notes.importNote({ kind: 'url', url: 'https://example.test/untitled' });

  expect(untitled).toMatchObject({ id: draft.id, title: 'New note', titleSource: 'provisional' });
  expect((await notes.body({ noteId: untitled.id })).text).toBe('Only a paragraph.');

  await expect(
    notes.importNote({ kind: 'file', name: 'scan.pdf', bytes: encode('%PDF') })
  ).rejects.toMatchObject({ kind: 'unsupported' });
  expect(await notes.count({})).toBe(2n);
});
