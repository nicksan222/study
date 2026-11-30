/** A text line drawn on a lecture page, positioned in points from the page's top-left corner. */
type Line = { text: string; size: number; top: number; bold?: boolean; color?: string };

type Page = { lines: Line[]; rule?: number };

const width = 1024;

const height = 768;

const margin = 94;

const ink = '0.122 0.161 0.216';

const accent = '0.2 0.478 0.392';

/** The text each lecture page shows, which the scripted transcription returns as well. */
function lecturePages(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const page = index + 1;

    if (page === 4)
      return {
        heading: 'Glycolysis',
        paragraphs: [
          'Glycolysis takes place in the cytoplasm and does not require oxygen.',
          'The net yield is 2 ATP and 2 NADH per glucose.'
        ]
      };

    if (page === 5)
      return {
        heading: 'Pyruvate oxidation',
        paragraphs: [
          'Each pyruvate enters the mitochondrion and is converted to acetyl-CoA, releasing one CO2 and one NADH.'
        ]
      };

    return { heading: `Cellular respiration, part ${page}`, paragraphs: [] as string[] };
  });
}

function escape(text: string) {
  return text.replace(/[\\()]/g, (match) => `\\${match}`);
}

function stream(page: Page) {
  const text = page.lines.map(
    ({ text, size, top, bold, color = ink }) =>
      `BT ${color} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${margin} ${height - top} Td (${escape(text)}) Tj ET`
  );
  const rule =
    page.rule === undefined
      ? []
      : [
          `${accent} RG 2 w ${margin} ${height - page.rule} m ${width - margin} ${height - page.rule} l S`
        ];

  return [...rule, ...text].join('\n');
}

/** A minimal text PDF of landscape lecture slides, with the reader's board content on page 4. */
export function lecturePdf(count = 24) {
  const pages: Page[] = lecturePages(count).map(({ heading, paragraphs }) => ({
    rule: 233,
    lines: [
      { text: 'BIOLOGY 101 · LECTURE 7', size: 18, top: 110, bold: true, color: accent },
      { text: 'Cellular respiration', size: 57, top: 199, bold: true },
      { text: heading, size: 36, top: 306, bold: true },
      ...paragraphs.map((text, line) => ({ text, size: 23, top: 365 + line * 60 }))
    ]
  }));
  const objects: string[] = [];
  // PDF object numbers start at 1, which is the array length after each push.
  const add = (body: string) => objects.push(body);
  const catalog = add('');
  const tree = add('');
  const regular = add(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const bold = add(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );
  const kids = pages.map((page) => {
    const content = stream(page);
    const contents = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

    return add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${width} ${height}] ` +
        `/Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${contents} 0 R >>`
    );
  });

  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] =
    `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;

    body += `${index + 1} 0 obj\n${object}\nendobj\n`;

    return offset;
  });
  const xref = body.length;

  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return Uint8Array.from(body, (char) => char.charCodeAt(0));
}

/** The scripted transcription of {@link lecturePdf}, as the vision model returns it. */
export function lectureTranscription(count = 24) {
  return JSON.stringify({
    pages: lecturePages(count).map(({ heading, paragraphs }, index) => ({
      page: index + 1,
      blocks: [
        { kind: 'heading', text: heading },
        ...paragraphs.map((text) => ({ kind: 'paragraph', text }))
      ]
    }))
  });
}
