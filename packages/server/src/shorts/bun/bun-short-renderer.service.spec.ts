import { createCanvas } from '@napi-rs/canvas';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';
import { expect, it } from 'vite-plus/test';

import { createTimeline, frameCount } from '../drawing/support/timeline.ts';
import type { ShortRecipe } from '../rendering/support/short-renderer.ts';
import { pagesOf } from '../scenes/support/pages.ts';
import { BunShortRenderer } from './bun-short-renderer.service.ts';

const SAMPLE_RATE = 24_000;

const timeline = createTimeline(
  'chalkboard',
  pagesOf([
    { scene: 'bold_claim', say: 'Look at this.', claim: 'Look at this' },
    { scene: 'full_picture', say: 'A green square.', picture: 1, title: 'A green square' }
  ])
);

function recipe(): ShortRecipe {
  const picture = createCanvas(40, 40);
  const context = picture.getContext('2d');

  context.fillStyle = '#00ff00';
  context.fillRect(0, 0, 40, 40);

  return {
    timeline,
    pictures: [new Uint8Array(picture.toBuffer('image/png'))],
    sound: {
      sampleRate: SAMPLE_RATE,
      samples: Float32Array.from(
        { length: Math.ceil(timeline.duration * SAMPLE_RATE) },
        (_, index) => Math.sin((index / SAMPLE_RATE) * 440 * 2 * Math.PI) / 2
      )
    }
  };
}

it('makes a vertical video with a voice that lasts as long as the pictures', async () => {
  const { video, poster } = await new BunShortRenderer().render(
    recipe(),
    new AbortController().signal
  );
  using input = new Input({ formats: ALL_FORMATS, source: new BufferSource(video) });
  const pictures = (await input.getPrimaryVideoTrack())!;
  const voice = (await input.getPrimaryAudioTrack())!;
  const sizes = [];

  for await (const packet of new EncodedPacketSink(pictures).packets())
    sizes.push(packet.byteLength);

  expect(await input.getMimeType()).toMatch(/^video\/mp4; codecs="avc1\.\w+, mp4a\.40\.2"$/);
  expect([await pictures.getDisplayWidth(), await pictures.getDisplayHeight()]).toEqual([
    720, 1280
  ]);
  expect(sizes).toHaveLength(frameCount(timeline));
  expect(await pictures.computeDuration()).toBeCloseTo(timeline.duration, 1);
  expect(await voice.computeDuration()).toBeCloseTo(timeline.duration, 0);
  expect(Array.from(poster.subarray(0, 3))).toEqual([0xff, 0xd8, 0xff]);
});

it('says when a picture could not be read', async () => {
  const broken = { ...recipe(), pictures: [new Uint8Array([1, 2, 3])] };

  await expect(
    new BunShortRenderer().render(broken, new AbortController().signal)
  ).rejects.toMatchObject({ kind: 'invalid_input' });
});

it('stops when it is cancelled', async () => {
  const cancellation = new AbortController();
  const rendering = new BunShortRenderer().render(recipe(), cancellation.signal);

  cancellation.abort();

  await expect(rendering).rejects.toMatchObject({ kind: 'cancelled' });
});
