/** @file Converts ordered vision transcription pages and blocks into the canonical anchored document representation. */

import type { z } from 'zod';

import type { visionTranscriptionOutputSchema } from '../dto/vision-transcription.dto.ts';
import type { Document } from '../entities/document.entity.ts';
import * as featureErrors from '../errors.ts';
import { plainBlock } from '../support/document.shared.ts';
import { document } from './common.decoder.ts';

export function visionDocument(
  pages: z.infer<typeof visionTranscriptionOutputSchema>['pages'],
  pageCount: number
): Document {
  if (pages.length !== pageCount || pages.some((page, index) => page.page !== index + 1))
    throw featureErrors.invalidInput('The model did not transcribe every page in order');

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
