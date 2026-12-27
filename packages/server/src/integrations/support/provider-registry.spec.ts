import { expect, test } from 'vite-plus/test';

import { integrationProvider, integrationProviders } from './provider-registry.ts';

const file = (path: string, text: string) => ({
  path,
  content: btoa(String.fromCharCode(...new TextEncoder().encode(text)))
});

test('imports nested vault notes, preserving metadata, links, embeds and original bytes', () => {
  const plan = integrationProvider('obsidian').capabilities.import!.plan({
    files: [
      file(
        'Biology/Cells.md',
        '---\ntitle: "Cell biology"\ntags: [science]\n---\n# Cells\n\nSee [[DNA|genes]] and ![[images/cell.png]].'
      ),
      file('Biology/DNA.md', '# DNA\n\nGenetic material.'),
      file('images/cell.png', 'image bytes'),
      file('.obsidian/app.json', '{}'),
      file('.trash/Deleted.md', 'deleted')
    ]
  });

  expect(plan.notes.map((item) => item.key)).toEqual(['Biology/Cells.md', 'Biology/DNA.md']);
  expect(plan.notes[0]).toMatchObject({
    title: 'Cell biology',
    text: '# Cells\n\nSee [[DNA|genes]] and ![[images/cell.png]].',
    metadata: 'title: "Cell biology"\ntags: [science]',
    attachments: ['images/cell.png'],
    links: [
      {
        raw: '[[DNA|genes]]',
        target: 'Biology/DNA.md',
        label: 'genes',
        fragment: '',
        embedded: false
      }
    ]
  });
  expect(plan.files.find((item) => item.path === 'Biology/Cells.md')?.content).toBe(
    file(
      '',
      '---\ntitle: "Cell biology"\ntags: [science]\n---\n# Cells\n\nSee [[DNA|genes]] and ![[images/cell.png]].'
    ).content
  );
  expect(plan.warnings).toEqual([]);
});

test('reports ambiguous and missing references without discarding note text or inventing targets', () => {
  const plan = integrationProvider('obsidian').capabilities.import!.plan({
    files: [
      file('Home.md', '[[Same]] [[Missing]] ![[photo.png]]\n```md\n[[not a link]]\n```'),
      file('a/Same.md', 'A'),
      file('b/Same.md', 'B')
    ]
  });

  expect(plan.notes.find((item) => item.key === 'Home.md')?.links).toEqual([]);
  expect(plan.warnings.map((warning) => warning.code)).toEqual([
    'ambiguous_link',
    'missing_link',
    'missing_attachment'
  ]);
  expect(plan.notes.find((item) => item.key === 'Home.md')?.text).toContain('[[Missing]]');
});

test.for(['../escape.md', '/absolute.md', 'a/../../escape.md', 'C:\\escape.md', 'a\\b.md'])(
  'rejects unsafe vault entry %s',
  (path) => {
    expect(() =>
      integrationProvider('obsidian').capabilities.import!.plan({ files: [file(path, 'text')] })
    ).toThrow();
  }
);

test('rejects duplicate paths and invalid text encoding; reports empty notes', () => {
  const provider = integrationProvider('obsidian').capabilities.import!;

  expect(() => provider.plan({ files: [file('A.md', 'one'), file('A.md', 'two')] })).toThrow();
  expect(() => provider.plan({ files: [{ path: 'A.md', content: '/w==' }] })).toThrow();
  expect(provider.plan({ files: [file('Empty.md', '   ')] }).warnings).toEqual([
    { code: 'empty_note', path: 'Empty.md', target: null }
  ]);
});

test('imports any folder of Markdown and text files, following links to either', () => {
  const plan = integrationProvider('markdown').capabilities.import!.plan({
    files: [
      file(
        'Home.markdown',
        '[Todo](todo.txt) [Cells](<Biology/Cells (draft).md> "Open") ![cell](cell(1).png)'
      ),
      file('todo.txt', 'Revise'),
      file('Biology/Cells (draft).md', 'Cells'),
      file('cell(1).png', 'image')
    ]
  });

  expect(plan.warnings).toEqual([]);
  expect(plan.notes.find((item) => item.key === 'Home.markdown')).toMatchObject({
    title: 'Home',
    attachments: ['cell(1).png'],
    links: [{ target: 'todo.txt' }, { target: 'Biology/Cells (draft).md' }]
  });
});

test.each([
  ['# Optics\n\nLight bends. [[Optics]]', 'Light bends. [[Optics]]'],
  ['## Optics\nLight bends.', 'Light bends.'],
  ['# Optics', '# Optics'],
  ['# Lenses\n\nLight bends.', '# Lenses\n\nLight bends.']
])('leaves out an opening heading that only repeats the title: %j', (written, text) => {
  const [note] = integrationProvider('markdown').capabilities.import!.plan({
    files: [file('Optics.md', written)]
  }).notes;

  expect(note).toMatchObject({ title: 'Optics', text });

  for (const link of note!.links) expect(text.slice(link.start, link.end)).toBe('[[Optics]]');
});

test('discovers provider capabilities without advertising unsupported export', () => {
  const folder = { kind: 'folder' };
  const zip = { kind: 'file', extension: '.zip' };

  expect(integrationProviders()).toEqual(
    [
      ['notion', zip],
      ['obsidian', folder],
      ['evernote', { kind: 'file', extension: '.enex' }],
      ['google-keep', zip],
      ['logseq', folder],
      ['markdown', folder]
    ].map(([id, source]) => ({ id, capabilities: ['import'], source }))
  );
  expect(() => integrationProvider('unknown')).toThrow();
});
