/** @file Defines small model agents for faithful PDF and pasted text conversion. */

import { visionTranscriptionInputSchema, visionTranscriptionOutputSchema } from '@study/contracts';
import { AgentRule } from '@study/contracts';
import { defineAgent } from '@study/server';

import { visionTranscriptionAgent } from './vision-transcription.ts';

export const pdfConversionAgent = defineAgent({
  id: 'pdf-text-conversion',
  customRules: [AgentRule.Transcription],
  input: visionTranscriptionInputSchema,
  output: visionTranscriptionOutputSchema,
  model: 'tiny',
  instructions: visionTranscriptionAgent.instructions,
  prompt: visionTranscriptionAgent.prompt,
  mode: 'object'
});
