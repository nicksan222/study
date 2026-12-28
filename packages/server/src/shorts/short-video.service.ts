import { Injectable } from '@nestjs/common';

import type { SourceId } from '#api/ids';
import { SourcesService } from '#sources';
import { NarrationService } from '#voice';

import { createTimeline } from './drawing/support/timeline.ts';
import { ShortRenderer } from './rendering/support/short-renderer.ts';
import { spokenSeconds, voiceTrack } from './rendering/support/voice-track.ts';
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
    const pictures = await Promise.all(drawing.pictures.map((id) => this.picture(id)));
    const spoken = await this.narration.narrate(
      drawing.pages.flatMap(({ lines }) => lines),
      narratorLanguages[drawing.language],
      cancellation
    );
    const timeline = createTimeline(drawing.style, drawing.pages, spoken?.map(spokenSeconds));
    const sound = spoken?.length ? { sound: voiceTrack(timeline, spoken) } : {};
    const rendered = await this.renderer.render({ timeline, pictures, ...sound }, cancellation);

    return { ...rendered, seconds: timeline.duration, voiced: 'sound' in sound };
  }

  private async picture(id: SourceId) {
    return new Uint8Array((await this.sources.sourceExport({ id })).bytes);
  }
}
