import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import { SpeechService } from '../speech.service.ts';

/** The browser has no local speech recognition. */
@Injectable()
export class WebSpeechService extends SpeechService {
  async transcribe(): Promise<never> {
    throw new StudyError('unsupported', 'Local dictation is unavailable in the browser');
  }
}
