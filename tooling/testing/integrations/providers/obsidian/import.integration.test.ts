/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies real Obsidian import behavior through Study application services.         │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks notes, links, attachments, exclusions and repeated import results.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Each test opens independent real application processes and disposable data.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { test } from '@study/testing';

import { obsidianVault } from './fixture.ts';

test.unit.stable('Obsidian imports vault notes', { timeout: 60000 }, async ({ expect }) => {
  await using vault = await obsidianVault('notes');

  const providers = await vault.client.integrations.providers({});

  expect(providers).toContainEqual({ id: 'obsidian', capabilities: ['import'] });
  const preview = await vault.preview();

  expect(preview.items.length).toBe(3);
  expect(preview.warnings.some((warning) => warning.code === 'empty_note')).toBe(true);
  const result = await vault.import();

  expect(result.status).toBe('completed');
  expect(result.items.map((item) => item.status)).toEqual(['imported', 'imported', 'imported']);
  const notes = await vault.client.notes.list({ limit: 100 });

  expect(notes.items.map((item) => item.title).sort()).toEqual(['Cell biology', 'DNA', 'Excluded']);
});

test.unit.stable(
  'Obsidian preserves links and attachments',
  { timeout: 60000 },
  async ({ expect }) => {
    await using vault = await obsidianVault('links-and-attachments');

    const result = await vault.import(['Excluded.md']);

    const documents = await vault.client.pages.list({ limit: 100, archived: false });
    const cells = documents.items.find((item) => item.title === 'Cell biology');

    expect(cells).toBeTruthy();
    const detail = await vault.client.pages.get({ id: cells!.id });

    expect(detail.version).toBeTruthy();
    expect(
      detail.version!.document.blocks.some((block) => block.text.includes('genetic material'))
    ).toBeTruthy();
    const dnaNote = result.items.find((item) => item.key === 'Biology/DNA.md')!.noteId;
    const links = detail
      .version!.document.blocks.flatMap((block) =>
        block.content.type === 'paragraph' ? block.content.inlines : []
      )
      .filter((inline) => inline.type === 'link');

    expect(links).toEqual([{ type: 'link', text: 'genetic material', href: `/note/${dnaNote}` }]);
    const sources = await vault.client.sources.list({ limit: 100 });
    const svg = sources.items.find((item) => item.name === 'cell.svg');

    expect(svg).toBeTruthy();
    const cellNote = result.items.find((item) => item.key === 'Biology/Cells.md')!.noteId;
    const thread = await vault.client.notes.thread({
      noteId: cellNote!,
      limit: 100
    });

    expect(
      thread.items.flatMap((message) => message.parts).some((part) => part.sourceId === svg!.id)
    ).toBeTruthy();
    const exported = await vault.client.sources.exportRevision({
      sourceId: svg!.id,
      revision: 1n
    });

    expect(new TextDecoder().decode(exported.bytes)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>'
    );
  }
);

test.unit.stable('Obsidian respects excluded notes', { timeout: 60000 }, async ({ expect }) => {
  await using vault = await obsidianVault('exclusions');

  const result = await vault.import(['Excluded.md']);

  expect(result.status).toBe('completed');
  expect(result.items.map((item) => item.status)).toEqual(['imported', 'imported', 'excluded']);
  const notes = await vault.client.notes.list({ limit: 100 });

  expect(notes.items.map((item) => item.title).sort()).toEqual(['Cell biology', 'DNA']);
});

test.unit.stable(
  'Reimporting an Obsidian vault avoids duplicates',
  { timeout: 60000 },
  async ({ expect }) => {
    await using vault = await obsidianVault('reimport');

    const first = await vault.import(['Excluded.md']);

    expect(first.status).toBe('completed');
    const second = await vault.import(['Excluded.md']);

    expect(second.status).toBe('completed');
    expect(second.items.map((item) => item.status)).toEqual(['unchanged', 'unchanged', 'excluded']);
    expect((await vault.client.notes.list({ limit: 100 })).items.length).toBe(2);
  }
);
