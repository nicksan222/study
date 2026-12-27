/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies that Markdown folders exported by a real application import completely.   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks titles, links, attachments and repeated imports of both Joplin export formats.  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Each test runs an independent real application profile and disposable data.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { test } from 'vite-plus/test';

import {
  importedNote,
  noteAttachments,
  noteText
} from '#tooling/testing/integrations/provider-import';

import { cellPicture, markdownFolder } from './driver.ts';

// Joplin keeps the exact title only in front matter; plain files carry a title safe for a name.
test.for([
  ['md', 'Cells_ an overview_'],
  ['md_frontmatter', 'Cells: an overview?']
] as const)(
  'Markdown imports the folder that Joplin exports as %s',
  { timeout: 60000 },
  async ([format, title], { expect }) => {
    await using folder = await markdownFolder(format);

    const result = await folder.import();
    const cells = result.items.find((item) => item.title === title)?.key ?? '';

    expect(result.status).toBe('completed');
    expect(result.warnings.map(({ code, path }) => [code, path])).toEqual([
      ['empty_note', 'Biology/Empty.md']
    ]);
    expect(result.items.map((item) => [item.title, item.status]).toSorted()).toEqual([
      [title, 'imported'],
      ['DNA', 'imported']
    ]);
    const text = await noteText(folder.client, result, cells);

    expect(text).toContain(
      `See [genetic material](/note/${importedNote(result, 'Biology/DNA.md')}).`
    );
    expect(text).toContain('- [x] Read chapter one');
    expect(Object.values(await noteAttachments(folder.client, result, cells))).toEqual([
      cellPicture
    ]);

    const repeated = await folder.import();

    expect(repeated.items.map((item) => item.status)).toEqual(['unchanged', 'unchanged']);
    expect((await folder.client.notes.list({ limit: 100 })).items).toHaveLength(2);
  }
);
