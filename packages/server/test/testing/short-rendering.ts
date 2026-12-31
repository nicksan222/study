import { BunSpeechSynthesisService } from '#core/speech/bun';

import { createTimeline } from '../../src/shorts/drawing/support/timeline.ts';
import type { ShortStyle } from '../../src/shorts/entities/short-style.entity.ts';
import type { ShortLanguage } from '../../src/shorts/entities/short.entity.ts';
import { renderShort } from '../../src/shorts/rendering/support/bun/render-short.ts';
import { spokenSeconds, voiceTrack } from '../../src/shorts/rendering/support/voice-track.ts';
import type { Page } from '../../src/shorts/scenes/support/pages.ts';
import type { ShortVideo } from '../../src/shorts/shorts.service.types.ts';
import { SupertonicStrategy } from '../../src/voice/strategies/supertonic.strategy.ts';

/** Half the size of the videos the app makes, since these are committed; still sharp enough to read. */
const COMPRESSION = 36;

interface Drawing {
  readonly style: ShortStyle;
  readonly language: ShortLanguage;
  readonly pages: readonly Page[];
  readonly pictures: readonly Uint8Array<ArrayBuffer>[];
}

/** The lines read by the narrator whose model files are in `voice`, a directory. */
async function narrate({ pages, language }: Drawing, voice: string) {
  const strategy = new SupertonicStrategy();

  return new BunSpeechSynthesisService().speak(
    {
      lines: pages.flatMap(({ lines }) => lines),
      language: language === 'english' ? 'en' : 'it',
      files: strategy.files((index) => `${voice}/${strategy.assets[index]!.filename}`)
    },
    new AbortController().signal
  );
}

/** Makes the video of a short as the app does, without a running app. Silent without a voice. */
export async function makeShortVideo(drawing: Drawing, voice?: string): Promise<ShortVideo> {
  const { style, pages, pictures } = drawing;
  const spoken = voice ? await narrate(drawing, voice) : undefined;
  const timeline = createTimeline(style, pages, spoken?.map(spokenSeconds), drawing.language);
  const sound = spoken ? { sound: voiceTrack(timeline, spoken) } : {};
  const rendered = await renderShort(
    { timeline, pictures, ...sound },
    () => undefined,
    COMPRESSION
  );

  return { ...rendered, seconds: timeline.duration, voiced: spoken !== undefined };
}
