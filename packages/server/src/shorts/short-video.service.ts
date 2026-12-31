import { Injectable } from '@nestjs/common';

import { SourcesService } from '#sources';
import { NarrationService } from '#voice';

import { createTimeline } from './drawing/support/timeline.ts';
import * as shortErrors from './errors.ts';
import { whileProgressing } from './rendering/support/progress-limit.ts';
import { ShortRenderer } from './rendering/support/short-renderer.ts';
import { spokenSeconds, voiceTrack } from './rendering/support/voice-track.ts';
import { scenePictures } from './scenes/support/scenes.ts';
import type { ShortDrawing, ShortVideo } from './shorts.service.types.ts';

const narratorLanguages = { english: 'en', italian: 'it' } as const;

/** Makes the video file of a short from its scenes, its pictures and the narrator's voice. */
@Injectable()
export class ShortVideoService {
  constructor(
    private readonly sources: SourcesService,
    private readonly narration: NarrationService,
    private readonly renderer: ShortRenderer
  ) {}

  async make(drawing: ShortDrawing, cancellation: AbortSignal): Promise<ShortVideo> {
    const pictures = await this.shownPictures(drawing);
    const spoken = await this.narration.narrate(
      drawing.pages.flatMap(({ lines }) => lines),
      narratorLanguages[drawing.language],
      cancellation
    );
    const timeline = createTimeline(
      drawing.style,
      drawing.pages,
      spoken?.map(spokenSeconds),
      drawing.language
    );
    const sound = spoken?.length ? { sound: voiceTrack(timeline, spoken) } : {};
    const rendered = await whileProgressing(
      this.renderer.stalledAfterMs,
      cancellation,
      async (signal, progressed) =>
        this.renderer.render({ timeline, pictures, ...sound }, signal, progressed),
      shortErrors.drawingStalled
    );

    return { ...rendered, seconds: timeline.duration, voiced: 'sound' in sound };
  }

  /** Loads the pictures its scenes show, leaving a gap for each other one the request came with. */
  private async shownPictures({ pages, pictures }: ShortDrawing) {
    const shown = new Set(pages.flatMap(({ scene }) => scenePictures(scene)));

    return Promise.all(
      pictures.map(async (id, index) =>
        shown.has(index + 1)
          ? new Uint8Array((await this.sources.sourceExport({ id })).bytes)
          : undefined
      )
    );
  }
}
