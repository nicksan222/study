/** @file Validates PDF readability and page count before source processing delegates page transcription. */

import * as featureErrors from '../errors.ts';

export async function decodePdf(bytes: Uint8Array): Promise<number> {
  const { PDFDocument } = await import('pdf-lib');
  let count: number;

  try {
    count = (await PDFDocument.load(bytes)).getPageCount();
  } catch (cause) {
    throw featureErrors.invalidInput('Cannot read PDF pages', { cause });
  }

  if (count < 1 || count > 2000)
    throw featureErrors.invalidInput('PDF has no pages or exceeds the page limit');

  return count;
}
