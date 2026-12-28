import { Injectable } from '@nestjs/common';

import { runIsolated } from '#core/isolation/bun';

import { SpeechSynthesisService } from '../speech-synthesis.service.ts';
import type { SpokenLine, SynthesisInput } from '../speech-synthesis.service.ts';

const worker = new URL('./synthesis-worker.ts', import.meta.url);

/** Local speech synthesis, each request in its own process because the native work blocks. */
@Injectable()
export class BunSpeechSynthesisService extends SpeechSynthesisService {
  async speak(input: SynthesisInput, cancellation: AbortSignal): Promise<readonly SpokenLine[]> {
    return runIsolated<readonly SpokenLine[]>(worker, input, cancellation);
  }
}
