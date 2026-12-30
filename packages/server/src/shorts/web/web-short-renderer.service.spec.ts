import { afterEach, beforeEach, expect, it } from 'vite-plus/test';

import { FRAME } from '../drawing/support/canvas.ts';
import { createTimeline } from '../drawing/support/timeline.ts';
import { openCanvas } from '../rendering/support/bun/canvas.ts';
import { pagesOf } from '../scenes/support/pages.ts';
import { WebShortRenderer } from './web-short-renderer.service.ts';

const recipe = {
  timeline: createTimeline(
    'chalkboard',
    pagesOf([{ scene: 'full_picture', say: 'A square.', picture: 1, title: 'A square' }])
  ),
  pictures: [new Uint8Array([1, 2, 3])]
};

const writtenOnly = {
  timeline: createTimeline(
    'chalkboard',
    pagesOf([{ scene: 'bold_claim', say: 'Look at this.', claim: 'Look at this' }])
  ),
  pictures: []
};

let online = true;

let encoded = (_frames: number): void => undefined;

/** The parts of a browser's worker that this host has none of. */
const parts = {
  self: { fonts: new Set() },
  FontFace: class {
    async load() {
      if (!online) throw new Error('A network error occurred');

      return this;
    }
  },
  OffscreenCanvas: class {
    private readonly context = openCanvas().context;

    getContext = () => this.context;

    convertToBlob = async () => new Blob();
  },
  VideoFrame: class {
    readonly codedWidth = FRAME.width;
    readonly codedHeight = FRAME.height;
    readonly displayWidth = FRAME.width;
    readonly displayHeight = FRAME.height;
    readonly colorSpace = { primaries: null, transfer: null, matrix: null, fullRange: null };
    readonly timestamp: number;

    constructor(_source: unknown, { timestamp }: { timestamp: number }) {
      this.timestamp = timestamp;
    }

    close = () => undefined;
  },
  VideoEncoder: class {
    static isConfigSupported = async () => ({ supported: true });

    readonly encodeQueueSize = 0;
    state = 'configured';
    private frames = 0;

    configure = () => undefined;

    encode = () => encoded(++this.frames);

    close = () => {
      this.state = 'closed';
    };
  },
  createImageBitmap: async () => {
    throw new Error('The source image could not be decoded');
  }
};

const names = Object.keys(parts);

const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));

beforeEach(() => {
  for (const [name, value] of Object.entries(parts))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
});

afterEach(() => {
  for (const [index, name] of names.entries()) {
    const original = originals[index];

    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const render = (renderer: WebShortRenderer) =>
  renderer.render(recipe, new AbortController().signal);

it('says when a picture could not be read', async () => {
  await expect(render(new WebShortRenderer())).rejects.toMatchObject({ kind: 'invalid_input' });
});

it('loads the lettering again for the next video after the network failed', async () => {
  const renderer = new WebShortRenderer();

  online = false;
  await expect(render(renderer)).rejects.toThrow('A network error occurred');

  online = true;
  await expect(render(renderer)).rejects.toMatchObject({ kind: 'invalid_input' });
});

it('stops between two frames when it is cancelled', async () => {
  const cancellation = new AbortController();
  const frames: number[] = [];
  let steps = 0;

  encoded = (frame) => {
    frames.push(frame);

    if (frame === 3) cancellation.abort();
  };

  await expect(
    new WebShortRenderer().render(writtenOnly, cancellation.signal, () => void steps++)
  ).rejects.toMatchObject({ kind: 'cancelled' });
  expect(frames).toEqual([1, 2, 3]);
  expect(steps).toBe(3);
});

it('makes no video in a worker that cannot draw', async () => {
  Reflect.deleteProperty(globalThis, 'OffscreenCanvas');

  const renderer = new WebShortRenderer();

  expect(await renderer.available()).toBe(false);
  await expect(render(renderer)).rejects.toMatchObject({ kind: 'unsupported' });
});
