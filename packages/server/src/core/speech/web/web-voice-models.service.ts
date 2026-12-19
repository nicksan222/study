import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import { VoiceModelsService } from '../voice-models.service.ts';

/** The browser has nowhere to install speech model files. */
@Injectable()
export class WebVoiceModelsService extends VoiceModelsService {
  model(): never {
    throw new StudyError('unsupported', 'Local dictation is unavailable in the browser');
  }
}
