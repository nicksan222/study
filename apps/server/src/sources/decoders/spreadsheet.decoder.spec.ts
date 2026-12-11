import { unzipSync, zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';

import { documentSchema } from '../entities/document.entity.ts';
import { detectedMime } from '../support/sniff.shared.ts';
import { decoderPath } from './capability.decoder.ts';
import { decodeSpreadsheet } from './spreadsheet.decoder.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

const sheetPath = 'xl/worksheets/sheet1.xml';

async function parts() {
  return unzipSync(await Bun.file(new URL('./fixtures/sample.xlsx', import.meta.url)).bytes());
}

test('Excel extracts ordered sheets and anchored worksheet cells', async () => {
  expect(
    decoderPath(detectedMime('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
  ).toBe('office');

  const decoded = await decodeSpreadsheet(zipSync(await parts()));

  expect(documentSchema.safeParse(decoded).success).toBe(true);
  expect(decoded.blocks.map(({ kind, text, anchor }) => [kind, text, anchor])).toStrictEqual([
    ['heading', 'Conteggio', { type: 'paragraph', index: 1 }],
    ['table', 'Cell & label |  | 0 | \n | 4 | 12.50% | ', { type: 'paragraph', index: 2 }],
    ['heading', 'Preparati', { type: 'paragraph', index: 3 }]
  ]);
  expect(decoded.blocks[1]?.content).toMatchObject({
    rows: [
      {
        cells: [
          {
            paragraphs: [
              [
                { text: 'Cell', marks: ['strong'] },
                { text: ' & label', marks: [] }
              ]
            ]
          },
          {},
          {},
          {}
        ]
      },
      { cells: [{}, {}, {}, {}] }
    ]
  });
});

test('Excel hyperlink ranges do not introduce worksheet cells', async () => {
  const archive = await parts();

  archive[sheetPath] = bytes(
    new TextDecoder()
      .decode(archive[sheetPath])
      .replace(
        '</worksheet>',
        '<hyperlinks><hyperlink ref="E1:I5" location="A1"/></hyperlinks></worksheet>'
      )
  );

  expect(
    (await decodeSpreadsheet(zipSync(archive))).blocks.map((block) => block.text)
  ).toStrictEqual(['Conteggio', 'Cell & label |  | 0 | \n | 4 | 12.50% | ', 'Preparati']);
});

test('Excel bounds expanded archives and worksheet cells', async () => {
  const archive = await parts();

  for (const extra of [
    new Uint8Array(16 * 1024 * 1024 + 1),
    bytes('<extra>' + '<c/>'.repeat(100_001) + '</extra>')
  ])
    await expect(
      decodeSpreadsheet(zipSync({ ...archive, 'xl/unused.xml': extra }))
    ).rejects.toMatchObject({ kind: 'invalid_input' });
});

test('Excel reserves a cell parsing budget for each declared sheet', async () => {
  const archive = await parts();
  const rows = Array.from({ length: 5001 }, (_, index) => {
    const row = index + 1;
    const cells = Array.from('ABCDEFGHIJ', (column) => `<c r="${column}${row}"><v>1</v></c>`);

    return `<row r="${row}">${cells.join('')}</row>`;
  });

  archive[sheetPath] = bytes(
    new TextDecoder()
      .decode(archive[sheetPath])
      .replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${rows.join('')}</sheetData>`)
  );
  await expect(decodeSpreadsheet(zipSync(archive))).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});
