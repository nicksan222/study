import { Injectable } from '@nestjs/common';
import { AgentRule, visionTranscriptionOutputSchema } from '@study/contracts';

import { Agent } from '../../core/ai/agent.base.ts';
import type { AgentPart } from '../../core/ai/agent.base.ts';
import {
  transcriptionParts,
  visionTranscriptionInput,
  visionTranscriptionInstructions
} from './vision-transcription.agent.ts';
import type {
  VisionTranscription,
  VisionTranscriptionInput
} from './vision-transcription.agent.ts';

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
