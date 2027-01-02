import { Injectable } from '@nestjs/common';
import { AgentRule } from '@study/server/api';

import { Agent } from '#core/ai';
import type { AgentPart } from '#core/ai';

import {
  visionTranscriptionInput,
  visionTranscriptionOutputSchema
} from '../dto/vision-transcription.dto.ts';
import type { VisionTranscriptionInput } from '../dto/vision-transcription.dto.ts';
import {
  transcriptionParts,
  visionTranscriptionInstructions
} from './vision-transcription.agent.ts';
import type { VisionTranscription } from './vision-transcription.agent.ts';

/** Converts a PDF faithfully into ordered, typed blocks on the small tier. */
@Injectable()
export class PdfTextConversionAgent extends Agent<VisionTranscriptionInput, VisionTranscription> {
  readonly name = 'sources.pdf-text-conversion';
  readonly tier = 'tiny';
  readonly input = visionTranscriptionInput;
  override readonly output = visionTranscriptionOutputSchema;
  override readonly rules = [AgentRule.Transcription.key];

  instructions(): string {
    return visionTranscriptionInstructions;
  }

  prompt(input: VisionTranscriptionInput): readonly AgentPart[] {
    return transcriptionParts(input);
  }
}
