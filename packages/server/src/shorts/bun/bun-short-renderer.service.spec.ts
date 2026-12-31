import { createCanvas, loadImage } from '@napi-rs/canvas';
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
    { scene: 'full_picture', say: 'A green square.', picture: 1, title: 'A green square' },
    { scene: 'bold_claim', say: 'Look at this.', claim: 'Look at this' }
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

/** How much of an encoded still is the green of the picture in it. */
async function greenIn(still: Uint8Array): Promise<number> {
  const { width, height } = await loadImage(still);
  const context = createCanvas(width, height).getContext('2d');

  context.drawImage(await loadImage(still), 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const green = data.filter(
    (value, at) => at % 4 === 1 && value > 200 && data[at - 1]! < 60 && data[at + 1]! < 60
  );

  return green.length / (width * height);
}

it('makes a vertical video with a voice that lasts as long as the pictures', async () => {
  let steps = 0;
  const { video, poster } = await new BunShortRenderer().render(
    recipe(),
    new AbortController().signal,
    () => void steps++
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
  expect(steps).toBe(sizes.length);
  expect(await pictures.computeDuration()).toBeCloseTo(timeline.duration, 1);
  expect(await voice.computeDuration()).toBeCloseTo(timeline.duration, 0);
  expect(await greenIn(poster)).toBeGreaterThan(0.1);
});

/** One moment of a video as a picture, decoded by a program that had no part in making it. */
async function stillAt(video: Uint8Array<ArrayBuffer>, seconds: number): Promise<Uint8Array> {
  const input = ['-loglevel', 'error', '-i', 'pipe:0', '-ss', String(seconds)];
  const output = ['-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'];
  const decoder = Bun.spawn(['ffmpeg', ...input, ...output], {
    stdin: video,
    stdout: 'pipe',
    stderr: 'inherit'
  });

  return new Response(decoder.stdout).bytes();
}

// The packages this repository installs have no H.264 decoder; the devcontainer and the server lane
// of CI install this one.
it.skipIf(!Bun.which('ffmpeg'))('shows each scene at its own time in the video', async () => {
  const { video } = await new BunShortRenderer().render(recipe(), new AbortController().signal);
  const green = [];

  for (const { start, duration } of timeline.pages)
    green.push(await greenIn(await stillAt(video, start + duration / 2)));

  expect(green).toEqual([expect.toSatisfy((share: number) => share > 0.1), 0]);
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
