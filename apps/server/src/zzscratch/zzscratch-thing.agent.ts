import { Injectable } from '@nestjs/common';
import type { Language } from '@study/contracts';
import { z } from 'zod';

import { Agent } from '../core/ai/agent.base.ts';

const inputSchema = z.object({ text: z.string().min(1) });

type ZzscratchThingInput = z.infer<typeof inputSchema>;

/** Answers in text; set `output` to a schema for a validated object instead. */
@Injectable()
export class ZzscratchThingAgent extends Agent<ZzscratchThingInput> {
  readonly name = 'zzscratch.zzscratch-thing';
  readonly tier = 'medium';
  readonly input = inputSchema;

  instructions(language: Language): string {
    return `Answer in the language with code ${language}.`;
  }

  prompt(input: ZzscratchThingInput): string {
    return input.text;
  }
}
