/** @file Validates PDF readability and page count before source processing delegates page transcription. */

import { StudyError } from '@study/contracts';

export async function decodePdf(bytes: Uint8Array): Promise<number> {
  const { PDFDocument } = await import('pdf-lib');
  let count: number;

  try {
    count = (await PDFDocument.load(bytes)).getPageCount();
  } catch (cause) {
    throw new StudyError('invalid_input', 'Cannot read PDF pages', { cause });
  }

  if (count < 1 || count > 2000)
    throw new StudyError('invalid_input', 'PDF has no pages or exceeds the page limit');

  return count;
}
