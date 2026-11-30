/** A text line drawn on a lecture page, positioned in points from the page's top-left corner. */
type Line = { text: string; size: number; top: number; bold?: boolean; color?: string };

type Page = { lines: Line[]; rule?: number };

/** The text one page shows, which a scripted transcription returns as well. */
type PageText = { heading: string; paragraphs: string[] };

type Size = { width: number; height: number };

const slide: Size = { width: 1024, height: 768 };

const sheet: Size = { width: 595, height: 842 };

const margin = 94;

const ink = '0.122 0.161 0.216';

const accent = '0.2 0.478 0.392';

/** The text each lecture page shows, which the scripted transcription returns as well. */
function lecturePages(count: number): PageText[] {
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

function stream(page: Page, { width, height }: Size) {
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

/** Landscape lecture slides under one kicker and title. */
function slides(kicker: string, title: string, texts: PageText[]) {
  return pdf(
    slide,
    texts.map(({ heading, paragraphs }) => ({
      rule: 233,
      lines: [
        { text: kicker, size: 18, top: 110, bold: true, color: accent },
        { text: title, size: 57, top: 199, bold: true },
        { text: heading, size: 36, top: 306, bold: true },
        ...paragraphs.map((text, line) => ({ text, size: 23, top: 365 + line * 60 }))
      ]
    }))
  );
}

/** A minimal text PDF of landscape lecture slides, with the reader's board content on page 4. */
export function lecturePdf(count = 24) {
  return slides('BIOLOGY 101 · LECTURE 7', 'Cellular respiration', lecturePages(count));
}

const mitosisPhases = ['Prophase', 'Prometaphase', 'Metaphase', 'Anaphase', 'Telophase'];

/** The eighteen slides of the cell division lecture. */
function cellDivisionPages(): PageText[] {
  return Array.from({ length: 18 }, (_, index) => ({
    heading: `${index + 1}. ${mitosisPhases[index % mitosisPhases.length]}`,
    paragraphs: ['Chromosomes, spindle fibres and the cell cycle checkpoints.']
  }));
}

/** An eighteen-slide lecture whose transcription is still in progress on the extracting board. */
export function cellDivisionPdf() {
  return slides('BIOLOGY 101 · LECTURE 8', 'Cell division', cellDivisionPages());
}

/** A four-page portrait lab report, as a scan of printed pages arrives. */
export function labReportPdf() {
  return pdf(
    sheet,
    ['Aim', 'Method', 'Observations', 'Discussion'].map((heading, index) => ({
      rule: 150,
      lines: [
        { text: 'LAB REPORT · ONION ROOT TIP', size: 12, top: 80, bold: true, color: accent },
        { text: 'Mitosis under the microscope', size: 24, top: 125, bold: true },
        { text: `${index + 1}. ${heading}`, size: 16, top: 200, bold: true },
        { text: 'Root tips were stained and observed at 400x.', size: 11, top: 235 }
      ]
    }))
  );
}

function pdf(size: Size, pages: Page[]) {
  const { width, height } = size;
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
    const content = stream(page, size);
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

function transcription(texts: PageText[]) {
  return JSON.stringify({
    pages: texts.map(({ heading, paragraphs }, index) => ({
      page: index + 1,
      blocks: [
        { kind: 'heading', text: heading },
        ...paragraphs.map((text) => ({ kind: 'paragraph', text }))
      ]
    }))
  });
}

/** The scripted transcription of {@link lecturePdf}, as the vision model returns it. */
export function lectureTranscription(count = 24) {
  return transcription(lecturePages(count));
}

/** The scripted transcription of {@link cellDivisionPdf}. */
export function cellDivisionTranscription() {
  return transcription(cellDivisionPages());
}
