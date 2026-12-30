import { afterEach, beforeEach, expect, it } from 'vite-plus/test';

import { createTimeline } from '../drawing/support/timeline.ts';
import { pagesOf } from '../scenes/support/pages.ts';
import { WebShortRenderer } from './web-short-renderer.service.ts';

const recipe = {
  timeline: createTimeline(
    'chalkboard',
    pagesOf([{ scene: 'full_picture', say: 'A square.', picture: 1, title: 'A square' }])
  ),
  pictures: [new Uint8Array([1, 2, 3])]
};

let online = true;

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
    getContext = () => ({});
  },
  VideoEncoder: class {
    static isConfigSupported = async () => ({ supported: true });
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
