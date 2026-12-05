import { Inject, Injectable, Optional } from '@nestjs/common';
import { text } from '@study/localization';
import { Language } from '@study/server/api';

import { AI_CREDENTIALS, AI_PREFERENCES } from '#core/ai';
import type { AiCredentials, AiPreferences } from '#core/ai';

import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { decoderPath } from './decoders/capability.decoder.ts';
import { checkInput, DEFAULT_MAX_BYTES } from './decoders/common.decoder.ts';
import { decodePdf } from './decoders/pdf.decoder.ts';
import { decodeText } from './decoders/text.decoder.ts';
import { visionDocument } from './decoders/vision.decoder.ts';
import type { ImportCapabilityInput } from './dto/check-import-capability.dto.ts';
import { textConversionInputSchema } from './dto/convert-text.dto.ts';
import type { ConversionStrategy } from './entities/conversion-strategy.entity.ts';
import { documentSchema } from './entities/document.entity.ts';
import type { Document } from './entities/document.entity.ts';
import type { ImportCapability } from './entities/import-capability.entity.ts';
import * as featureErrors from './errors.ts';
import type {
  ConversionInput,
  ConversionContext,
  ConversionStrategyDescription
} from './source-conversion.service.types.ts';

const MAX_CONVERTED_TEXT = 100_000;

const conversionStrategies: readonly ConversionStrategyDescription[] = [
  { id: 'chatgpt', label: 'ConversionChatGpt', supportedInputs: ['text', 'pdf'] }
];

function convertedDocument(value: Document): Document {
  const document = documentSchema.parse(value);
  const size = document.blocks.reduce((total, block) => total + block.text.length, 0);

  if (!size || size > MAX_CONVERTED_TEXT)
    throw featureErrors.invalidInput('Conversion returned empty or oversized text');

  return document;
}

/** Resolves supported input formats and converts source content into anchored documents. */
@Injectable()
export class SourceConversionService {
  constructor(
    @Optional() @Inject(AI_CREDENTIALS) private readonly credentials?: AiCredentials,
    @Optional() @Inject(AI_PREFERENCES) private readonly preferences?: AiPreferences
  ) {}

  async conversionStrategies(): Promise<ConversionStrategy[]> {
    const language = (await this.preferences?.language()) ?? Language.ENGLISH;
    const locale = language === Language.ITALIAN ? 'italian' : 'english';

    return conversionStrategies.map((strategy) => ({
      id: strategy.id,
      name: text(locale, strategy.label),
      supportedInputs: [...strategy.supportedInputs]
    }));
  }

  conversionStrategy(id: string): ConversionStrategyDescription {
    const strategy = conversionStrategies.find((item) => item.id === id);

    if (!strategy) throw featureErrors.unsupported('Conversion strategy is unavailable');

    return strategy;
  }

  conversionStrategyForInput(
    preferredId: string,
    kind: ConversionInput['kind']
  ): ConversionStrategyDescription {
    const strategy = this.conversionStrategy(preferredId);

    if (!strategy.supportedInputs.includes(kind))
      throw featureErrors.unsupported('No conversion strategy supports this input');

    return strategy;
  }

  /** Converts pasted text or a PDF into a document with the strategy's agents. */
  async convertDocument(
    strategyId: string,
    input: ConversionInput,
    context: ConversionContext
  ): Promise<Document> {
    this.conversionStrategyForInput(strategyId, input.kind);

    if (input.kind === 'text') {
      if (!textConversionInputSchema.safeParse({ text: input.text }).success)
        throw featureErrors.invalidInput('Invalid conversion input');

      const markdown = await context.generate(TextConversionAgent, { text: input.text });

      return convertedDocument(
        decodeText({
          bytes: new TextEncoder().encode(markdown),
          kind: 'text',
          mime: 'text/markdown'
        })
      );
    }

    checkInput(input.bytes, DEFAULT_MAX_BYTES);
    const pageCount = await decodePdf(input.bytes).catch((cause: unknown) => {
      throw featureErrors.invalidInput('Cannot read PDF', { cause });
    });
    const transcription = await context.generate(PdfTextConversionAgent, {
      prompt: `Transcribe all ${pageCount} page(s) in order.`,
      data: input.bytes.toBase64(),
      mediaType: 'application/pdf'
    });
    let document: Document;

    try {
      document = visionDocument(transcription.pages, pageCount);
    } catch (cause) {
      throw featureErrors.invalidInput('Invalid PDF transcription', { cause });
    }

    return convertedDocument(document);
  }

  /** Transcribes one image into a single-page document with the vision agent. */
  async transcribeImage(
    image: { bytes: Uint8Array; mime: string },
    context: ConversionContext
  ): Promise<Document> {
    checkInput(image.bytes, DEFAULT_MAX_BYTES);

    const transcription = await context.generate(VisionTranscriptionAgent, {
      prompt: 'Transcribe all 1 page(s) in order.',
      data: image.bytes.toBase64(),
      mediaType: image.mime
    });

    return visionDocument(transcription.pages, 1);
  }

  decodeImportedMarkdown(bytes: Uint8Array): Document {
    return decodeText({ bytes, kind: 'text', mime: 'text/markdown' });
  }

  async importCapability(input: ImportCapabilityInput): Promise<ImportCapability> {
    const path = decoderPath(input);
    const account = this.credentials ? await this.credentials.account() : undefined;
    const authentication =
      account === undefined
        ? 'unavailable'
        : account?.refreshToken
          ? 'session_configured'
          : 'signed_out';

    return {
      kind: input.kind,
      recognized: input.kind !== 'other',
      status: path === 'none' || path === 'vision' ? 'unavailable' : 'supported',
      path,
      reason:
        path === 'none'
          ? 'no_decoder'
          : path === 'vision'
            ? 'provider_unverified'
            : 'local_decoder',
      provider: { authentication, capability: 'unverified' }
    };
  }
}
