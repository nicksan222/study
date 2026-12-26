/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies real Logseq import behavior through Study application services.           │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks pages, journals, references, tasks, attachments and repeated imports.           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Each test opens independent real application processes and disposable data.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { test } from 'vite-plus/test';

import { noteAttachments, noteText } from '#tooling/testing/integrations/provider-import';

import { cellPicture, logseqGraph } from './driver.ts';

// Logseq publishes no Linux arm64 build of its last release that keeps notes as Markdown files.
test.skipIf(process.arch === 'arm64')(
  'Logseq imports a graph once, showing what Logseq shows',
  { timeout: 120000 },
  async ({ expect }) => {
    await using graph = await logseqGraph('graph');

    const result = await graph.import();
    const text = (key: string) => noteText(graph.client, result, key);

    expect(result.status).toBe('completed');
    // Logseq creates the blank Contents page; its settings folder is not part of the notes.
    expect(result.warnings).toEqual([
      { code: 'empty_note', path: 'pages/contents.md', target: null }
    ]);
    expect(result.items.map(({ title, status }) => [title, status]).toSorted()).toEqual([
      ['Biology/Cells', 'imported'],
      ['DNA', 'imported'],
      ['Jan 31st, 2024', 'imported']
    ]);
    const link = (label: string, key: string) =>
      `[${label}](/note/${result.items.find((item) => item.key === key)?.noteId})`;
    const cells = await text('pages/Biology___Cells.md');

    expect(cells).toContain(
      `See ${link('DNA', 'pages/DNA.md')} and ${link('genetic material', 'pages/DNA.md')}`
    );
    expect(cells).toContain('Holds [[Chromosomes]]');
    expect(cells).toContain('- [ ] Draw a cell');
    expect(cells).toContain('- [x] Read chapter one');
    expect(cells).not.toContain('id::');
    expect(await text('pages/DNA.md')).toBe('- Carries **genetic** information.\n- Organelles');
    expect(await text('journals/2024_01_31.md')).toBe(
      `- Revised ${link('Biology/Cells', 'pages/Biology___Cells.md')} #exam`
    );
    expect(await noteAttachments(graph.client, result, 'pages/Biology___Cells.md')).toEqual({
      'cell.svg': cellPicture
    });

    const repeated = await graph.import();

    expect(repeated.items.map((item) => item.status)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged'
    ]);
    expect((await graph.client.notes.list({ limit: 100 })).items).toHaveLength(3);
  }
);
