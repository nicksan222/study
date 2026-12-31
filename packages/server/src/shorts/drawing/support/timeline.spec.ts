import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../rendering/support/bun/canvas.ts';
import { voiceTrack } from '../../rendering/support/voice-track.ts';
import { pagesOf } from '../../scenes/support/pages.ts';
import type { Scene } from '../../scenes/support/scenes.ts';
import { FRAME } from './canvas.ts';
import { createTimeline, drawFrame } from './timeline.ts';
import { TRANSITION } from './transition.ts';

const scenes: Scene[] = [
  { scene: 'bold_claim', say: 'Venus spins backwards.', claim: 'Venus spins backwards' },
  {
    scene: 'steps',
    say: 'Here is how we know.',
    title: 'How we know',
    steps: [{ text: 'Send radar waves' }, { text: 'Time the echo' }]
  },
  {
    scene: 'quick_quiz',
    say: 'Which planet spins backwards?',
    question: 'Which planet spins backwards?',
    options: ['Venus', 'Mars'],
    answer: 1
  }
];

it('starts each scene when the one before has ended', () => {
  const { pages, duration } = createTimeline('bold', pagesOf(scenes));
  const ends = pages.map((page) => page.start + page.duration);

  expect(pages.map(({ start }) => start)).toEqual([0, ...ends.slice(0, -1)]);
  expect(duration).toBe(ends.at(-1));
});

it('gives a question time to be answered after it is read', () => {
  const quiz = createTimeline('bold', pagesOf(scenes)).pages.at(-1)!;

  expect(quiz.duration - quiz.captions.at(-1)!.start).toBeGreaterThan(4);
});

it('follows the recorded voice, one beat for every line', () => {
  const { pages } = createTimeline('bold', pagesOf(scenes), [4, 2, 1.5, 3, 2]);
  const [claim, steps] = pages;

  expect(claim!.duration).toBeGreaterThan(4);
  expect(steps!.beats).toEqual([0, 2.25, 4]);
  expect(steps!.captions.at(-1)!.start).toBeGreaterThanOrEqual(4);
  expect(steps!.duration).toBeGreaterThan(7);
});

it('puts every recorded line where its caption is', () => {
  const sampleRate = 100;
  const spoken = [4, 2, 1.5, 3, 2];
  const timeline = createTimeline('bold', pagesOf(scenes), spoken);
  const track = voiceTrack(
    timeline,
    spoken.map((seconds, index) => ({
      sampleRate,
      samples: new Float32Array(seconds * sampleRate).fill(index + 1)
    }))
  );
  const steps = timeline.pages[1]!;
  const at = (time: number) => track.samples[Math.round(time * sampleRate)];

  expect(track.samples.length).toBe(Math.ceil(timeline.duration * sampleRate));
  expect(steps.beats.map((beat) => at(steps.start + beat + 0.1))).toEqual([2, 3, 4]);
  expect(at(steps.start - 0.1)).toBe(0);
});

it('keeps the page that leaves moving until it is gone', () => {
  const timeline = createTimeline('blueprint', pagesOf(scenes));
  const [, steps] = timeline.pages;
  const left = (share: number) => {
    const { context } = openCanvas();

    drawFrame(context, timeline, steps!.start + TRANSITION * share, []);

    // The scanning line has not come this far down yet, so this is still the page before.
    return Bun.hash(context.getImageData(0, 800, FRAME.width, 100).data);
  };

  expect(left(0.05)).not.toBe(left(0.2));
});
