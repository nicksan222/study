/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Converts PDF pages and pasted text with the configured AI model provider.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Prepares faithful transcription inputs and validates ordered page outputs.             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Workflow activities supply model execution and own retries and publication.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { StudyError } from '@study/contracts';

import { pdfConversionAgent } from '#server/features/sources/agents/pdf-text-conversion';
import { textConversionAgent } from '#server/features/sources/agents/text-conversion';
import { decodePdf } from '#server/features/sources/decoders/pdf';
import { decodeText } from '#server/features/sources/decoders/text';
import { visionDocument } from '#server/features/sources/decoders/vision';

import type { ConversionStrategy } from './registry.ts';

export const chatGptConversion: ConversionStrategy = {
  id: 'chatgpt',
  label: 'ConversionChatGpt',
  supportedInputs: ['text', 'pdf'],
  convert: async (input, context) => {
    if (input.kind === 'text') {
      const output = await context.generate(textConversionAgent, { text: input.text });

      return decodeText({
        bytes: new TextEncoder().encode(output),
        kind: 'text',
        mime: 'text/markdown'
      });
    }

    let pageCount: number;

    try {
      pageCount = await decodePdf(input.bytes);
    } catch (cause) {
      throw cause instanceof StudyError
        ? cause
        : new StudyError('invalid_input', 'Cannot read PDF', { cause });
    }

    const output = await context.generate(pdfConversionAgent, {
      prompt: `Transcribe all ${pageCount} page(s) in order.`,
      data: input.bytes,
      mediaType: 'application/pdf'
    });

    try {
      return visionDocument(output.pages, pageCount);
    } catch (cause) {
      throw cause instanceof StudyError
        ? cause
        : new StudyError('invalid_input', 'Invalid PDF transcription', { cause });
    }
  }
};
