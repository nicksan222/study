import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import { SpeechSynthesisService } from '../speech-synthesis.service.ts';

/** The browser has nowhere to keep a voice, so nothing is read aloud there. */
@Injectable()
export class WebSpeechSynthesisService extends SpeechSynthesisService {
  async speak(): Promise<never> {
    throw new StudyError('unsupported', 'Narration is unavailable in the browser');
  }
}
