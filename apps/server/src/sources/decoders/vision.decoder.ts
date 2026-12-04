/** @file Converts ordered vision transcription pages and blocks into the canonical anchored document representation. */

import type { visionTranscriptionOutputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import type { Document } from '@study/contracts';
import type { z } from 'zod';

import { document } from './common.decoder.ts';

export function visionDocument(
  pages: z.infer<typeof visionTranscriptionOutputSchema>['pages'],
  pageCount: number
): Document {
  if (pages.length !== pageCount || pages.some((page, index) => page.page !== index + 1))
    throw new StudyError('invalid_input', 'The model did not transcribe every page in order');

  return document(
    pages.flatMap((page) =>
      page.blocks.map((block) =>
        plainBlock(block.kind, block.text, { type: 'page', page: page.page })
      )
    ),
    'vision',
    {
      pageCount,
      provider: 'chatgpt',
      omissions: ['provider_structure', 'layout', 'embedded_media']
    }
  );
}
