import { Module } from '@nestjs/common';

import { HttpFetch } from '../http/http-fetch.service.ts';
import { SpeechService } from './speech.service.ts';
import { SPEECH_FETCH, VoiceModelsService } from './voice-models.service.ts';

/** Local speech recognition and the explicit installation of its model files. */
@Module({
  providers: [
    SpeechService,
    VoiceModelsService,
    { provide: SPEECH_FETCH, inject: [HttpFetch], useFactory: (http: HttpFetch) => http.fetch }
  ],
  exports: [SpeechService, VoiceModelsService]
})
export class SpeechModule {}
