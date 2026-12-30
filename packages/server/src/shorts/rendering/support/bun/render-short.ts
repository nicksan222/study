import { registerAacEncoder } from '@mediabunny/aac-encoder';
import type { Canvas } from '@napi-rs/canvas';
import { createH264MP4WorkerEncoder } from 'h264-mp4-encoder';
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSource,
  BufferSource,
  BufferTarget,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
  Quality
} from 'mediabunny';

import { FRAME } from '../../../drawing/support/canvas.ts';
import { FRAMES_PER_SECOND } from '../../../drawing/support/timeline.ts';
import { frameTimes, openDrawing } from '../short-renderer.ts';
import type { RenderedShort, ShortRecipe, Sound } from '../short-renderer.ts';
import { decodePicture, openCanvas } from './canvas.ts';

/** Keeps lettering crisp at roughly 5 to 10 MB a minute; higher numbers are smaller and blurrier. */
const COMPRESSION = 28;

const JPEG_QUALITY = 80;

export async function renderShort(
  recipe: ShortRecipe,
  progressed: () => void,
  compression = COMPRESSION
): Promise<RenderedShort> {
  const { timeline, sound } = recipe;
  const { canvas, context } = openCanvas();
  const draw = await openDrawing(context, recipe, decodePicture);

  const poster = new Uint8Array(await canvas.encode('jpeg', JPEG_QUALITY));
  const drawNext = (time: number) => {
    draw(time);
    progressed();
  };
  const video = await encodeFrames(canvas, frameTimes(timeline), drawNext, compression);

  return { video: await writeVideo(video, sound), poster };
}

/** Draws every moment and encodes it, giving a video without sound. */
async function encodeFrames(
  canvas: Canvas,
  times: readonly number[],
  draw: (time: number) => unknown,
  compression: number
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = await createH264MP4WorkerEncoder({
    ...FRAME,
    frameRate: FRAMES_PER_SECOND,
    quantizationParameter: compression,
    speed: 3,
    groupOfPictures: FRAMES_PER_SECOND * 2
  });

  try {
    for (const time of times) {
      draw(time);
      await encoder.addFrame({ data: new Uint8Array(canvas.data()), format: 'rgba' });
    }

    return new Uint8Array(await encoder.finalize());
  } finally {
    encoder.delete();
  }
}

/** Puts the encoded pictures and the voice in one file that starts playing before it is all read. */
async function writeVideo(
  silent: Uint8Array<ArrayBuffer>,
  sound: Sound | undefined
): Promise<Uint8Array<ArrayBuffer>> {
  using input = new Input({ formats: ALL_FORMATS, source: new BufferSource(silent) });
  const track = (await input.getPrimaryVideoTrack())!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const video = new EncodedVideoPacketSource('avc');
  const audio = sound && voiceSource();

  output.addVideoTrack(video, { frameRate: FRAMES_PER_SECOND });

  if (audio) output.addAudioTrack(audio);

  await output.start();

  if (audio) await addVoice(audio, sound);

  const decoderConfig = (await track.getDecoderConfig())!;

  for await (const packet of new EncodedPacketSink(track).packets())
    await video.add(packet, { decoderConfig });

  await output.finalize();

  return new Uint8Array(target.buffer!);
}

function voiceSource(): AudioSampleSource {
  registerAacEncoder();

  return new AudioSampleSource({ codec: 'aac', quality: new Quality('medium') });
}

async function addVoice(source: AudioSampleSource, sound: Sound): Promise<void> {
  using voice = new AudioSample({
    data: sound.samples,
    format: 'f32',
    numberOfChannels: 1,
    sampleRate: sound.sampleRate,
    timestamp: 0
  });

  await source.add(voice);
  source.close();
}
