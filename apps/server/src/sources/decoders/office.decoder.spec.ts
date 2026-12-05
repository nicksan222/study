import { zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';

import { decodeOffice } from './office.decoder.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

const fixture = (name: string) => Bun.file(new URL(`./fixtures/${name}`, import.meta.url)).bytes();

test('Office decoders preserve structures and reject malformed or oversized archives', async () => {
  for (const [name, kind, expected] of [
    ['sample.docx', 'document', ['Heading', 'First paragraph']],
    ['table.docx', 'document', ['Before', 'Left | Right', 'After']],
    [
      'nested-tables.docx',
      'document',
      ['Before', 'Inner A | Inner B\nInner C', 'After | Outer second']
    ],
    [
      'wrapped.docx',
      'document',
      ['Wrapped document', 'Before Wrapped', 'Nested', 'Wrapped after After | Other cell']
    ],
    ['sample.pptx', 'slides', ['Slide 2', 'Speaker notes', 'Slide 1']],
    ['interleaved.pptx', 'slides', ['Before', 'Cell', 'After']]
  ] as const) {
    const document = await decodeOffice({ kind, bytes: await fixture(name) });

    expect(
      document.blocks.map((block) => block.text),
      name
    ).toStrictEqual(expected);
  }

  const slides = await decodeOffice({ kind: 'slides', bytes: await fixture('sample.pptx') });

  expect(slides.meta.pageCount).toBe(2);
  expect(slides.blocks.map((block) => block.anchor)).toStrictEqual([
    { type: 'slide', index: 1 },
    { type: 'slide', index: 1 },
    { type: 'slide', index: 2 }
  ]);

  for (const name of [
    'malformed.docx',
    'oversized.docx',
    'missing-slide.pptx',
    'missing-notes.pptx'
  ])
    await expect(
      decodeOffice({
        kind: name.endsWith('.docx') ? 'document' : 'slides',
        bytes: await fixture(name)
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });

  await expect(decodeOffice({ kind: 'document', bytes: bytes('bad') })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});

test('Word keeps each table together and its title above its sections', async () => {
  const cell = (value: string) => `<w:tc><w:p><w:r><w:t>${value}</w:t></w:r></w:p></w:tc>`;
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Laboratorio</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Risultati</w:t></w:r></w:p>
    <w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Fase')}${cell('Conteggio')}</w:tr>
    <w:tr>${cell('Metafase')}${cell('12')}</w:tr></w:tbl>
    <w:tbl><w:tr>${cell('Seconda tabella')}</w:tr></w:tbl>
  </w:body></w:document>`;
  const result = await decodeOffice({
    kind: 'document',
    bytes: zipSync({ 'word/document.xml': bytes(xml) })
  });

  expect(result.blocks.map((block) => block.content)).toMatchObject([
    { type: 'heading', level: 1 },
    { type: 'heading', level: 2 },
    {
      type: 'table',
      rows: [
        { cells: [{ header: true }, { header: true }] },
        { cells: [{ header: false }, { header: false }] }
      ]
    },
    { type: 'table', rows: [{ cells: [{ header: false }] }] }
  ]);
});

test('Office retains extracted marks and cells and reports nested-table loss', async () => {
  const word = await decodeOffice({ kind: 'document', bytes: await fixture('sample.docx') });
  const [heading, paragraph] = word.blocks.map((block) => block.content);

  expect(heading?.type === 'heading' && heading.inlines[0]).toStrictEqual({
    type: 'text',
    text: 'Heading',
    marks: ['strong']
  });
  expect(paragraph?.type === 'paragraph' && paragraph.inlines[0]).toStrictEqual({
    type: 'text',
    text: 'First paragraph',
    marks: ['emphasis']
  });
  const table = (await decodeOffice({ kind: 'document', bytes: await fixture('table.docx') }))
    .blocks[1]!.content;

  expect(
    table.type === 'table' &&
      table.rows[0]!.cells.map((cell) => {
        const inline = cell.paragraphs[0]![0]!;

        return inline.type === 'text' && inline.text;
      })
  ).toStrictEqual(['Left', 'Right']);
  const nested = await decodeOffice({
    kind: 'document',
    bytes: await fixture('nested-tables.docx')
  });

  expect(nested.meta.omissions).toContain('nested_table');
});
