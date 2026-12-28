import { Injectable } from '@nestjs/common';

import type { SourceId } from '#api/ids';
import { SourcesService } from '#sources';

import { createTimeline } from './drawing/timeline.ts';
import { ShortRenderer } from './rendering/short-renderer.ts';
import type { ShortDrawing, ShortVideo } from './shorts.service.types.ts';

/** Makes the video file of a short from its scenes, its pictures and the narrator's voice. */
@Injectable()
export class ShortVideoService {
  constructor(
    private readonly sources: SourcesService,
    private readonly renderer: ShortRenderer
  ) {}

  async make(drawing: ShortDrawing, cancellation: AbortSignal): Promise<ShortVideo> {
    const pictures = await Promise.all(drawing.pictures.map((id) => this.picture(id)));
    const timeline = createTimeline(drawing.style, drawing.pages);
    const rendered = await this.renderer.render({ timeline, pictures }, cancellation);

    return { ...rendered, seconds: timeline.duration, voiced: false };
  }

  private async picture(id: SourceId) {
    return new Uint8Array((await this.sources.sourceExport({ id })).bytes);
  }
}
