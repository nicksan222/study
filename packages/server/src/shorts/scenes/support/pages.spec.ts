import { expect, it } from 'vite-plus/test';

import { exampleScenes } from '#test/short-scenes';

import { createTimeline, readingSeconds } from '../../drawing/support/timeline.ts';
import { pagesOf, splitIntoParts } from './pages.ts';
import { presetOf, sceneSchema } from './scenes.ts';
import type { Scene } from './scenes.ts';

const vocabulary = (count: number): Scene => ({
  scene: 'vocabulary',
  say: 'Learn these words.',
  title: 'Kitchen words',
  words: Array.from({ length: count }, (_, index) => ({
    word: `Word ${index + 1}`,
    meaning: `The meaning of word number ${index + 1}`
  }))
});

const takeaway: Scene = { scene: 'takeaway', say: 'Say them aloud.', takeaway: 'Say them aloud' };

const chapterOf = (part: number, parts: number) =>
  ({
    scene: 'chapter',
    say: `Part ${part} of ${parts}.`,
    series: 'Kitchen words',
    part,
    parts
  }) as const;

const wordsOn = (scene: Scene) =>
  scene.scene === 'vocabulary' ? scene.words.map(({ word }) => word) : [];

it('spreads a long list over pages without losing, repeating or reordering an entry', () => {
  const scene = vocabulary(9);
  const pages = pagesOf([scene]);

  expect(pages.map((page) => wordsOn(page.scene).length)).toEqual([3, 3, 3]);
  expect(pages.flatMap((page) => wordsOn(page.scene))).toEqual(wordsOn(scene));
  expect(pages.map(({ first, total }) => [first, total])).toEqual([
    [0, 9],
    [3, 9],
    [6, 9]
  ]);
});

it('introduces a list once and then says every entry', () => {
  const pages = pagesOf([vocabulary(5)]);

  expect(pages.map(({ opening }) => opening)).toEqual([1, 0]);
  expect(pages.flatMap(({ lines }) => lines).slice(0, 2)).toEqual([
    'Learn these words.',
    'Word 1. The meaning of word number 1.'
  ]);
  expect(pages.flatMap(({ lines }) => lines)).toHaveLength(6);
});

it('says the line written for an entry in place of its text', () => {
  const [page] = pagesOf([
    {
      scene: 'key_points',
      say: 'Two things matter.',
      title: 'Light',
      points: [
        { text: 'It is fast', symbol: 'lightning', say: 'Nothing is faster.' },
        { text: 'It bends' }
      ]
    }
  ]);

  expect(page?.lines).toEqual(['Two things matter.', 'Nothing is faster.', 'It bends.']);
});

const examples = (name: Scene['scene']) => exampleScenes.en.filter(({ scene }) => scene === name);

it('reads only what an entry shows, never the names of its options', () => {
  for (const page of pagesOf(exampleScenes.en)) {
    const { list } = presetOf(page.scene);

    if (!list) continue;

    const spoken = page.lines.join(' ');

    expect(spoken).not.toMatch(/\b(true|false|undefined)\b|\.\./);
    expect(spoken).not.toMatch(/(^|\. )(first|second|[a-z]+-[a-z]+)\./);
  }

  expect(examples('dialogue').flatMap((scene) => pagesOf([scene])[0]!.lines)).not.toContain(
    expect.stringMatching(/^(first|second)\b/)
  );
});

it.each([
  ['english', 'Wrong: It is a gas.'],
  ['italian', 'Sbagliato: It is a gas.']
] as const)('says in %s that a wrong entry of a checklist is wrong', (language, line) => {
  const scene = sceneSchema.parse({
    scene: 'checklist',
    say: 'What is glass?',
    title: 'Glass',
    items: [
      { text: 'It is a solid', good: true },
      { text: 'It is a gas', good: false }
    ]
  });

  expect(pagesOf([scene], language)[0]?.lines).toEqual(['What is glass?', 'It is a solid.', line]);
});

it('does not end a sentence twice', () => {
  const [page] = pagesOf([
    {
      scene: 'key_points',
      say: 'Look.',
      title: 'Light',
      points: [{ text: 'Is it fast?' }, { text: '光は速い。' }]
    }
  ]);

  expect(page?.lines).toEqual(['Look.', 'Is it fast?', '光は速い。']);
});

it('keeps short material in one short', () => {
  expect(
    splitIntoParts(pagesOf([vocabulary(3), takeaway]), readingSeconds, chapterOf)
  ).toHaveLength(1);
});

it('splits the longest list a writer can give into shorts that each say where they belong', () => {
  const list = sceneSchema.parse(vocabulary(200));
  const parts = splitIntoParts(pagesOf([list, takeaway]), readingSeconds, chapterOf);
  const scenes = parts.map((pages) => pages.map(({ scene }) => scene));

  expect(parts.length).toBeGreaterThan(5);
  expect(scenes.flat().flatMap(wordsOn)).toEqual(wordsOn(list));
  expect(scenes[0]?.[0]?.scene).toBe('vocabulary');
  expect(scenes.slice(1).map(([opening]) => opening)).toEqual(
    scenes.slice(1).map((_, index) => chapterOf(index + 2, parts.length))
  );

  for (const pages of parts) {
    const { duration } = createTimeline('notebook', pages);

    expect(duration).toBeGreaterThan(20);
    expect(duration).toBeLessThanOrEqual(45);
  }
});

it('keeps to the promised length when every line is as long as it may be', () => {
  const points = Array.from({ length: 12 }, () => ({
    text: 'It matters',
    say: 'A long line about it. '.repeat(8).slice(0, 160)
  }));
  const list = sceneSchema.parse({
    scene: 'key_points',
    say: 'An opening. '.repeat(20).trim(),
    title: 'Points',
    points
  });
  const parts = splitIntoParts(pagesOf([list, takeaway]), readingSeconds, chapterOf);

  for (const pages of parts)
    expect(createTimeline('notebook', pages).duration).toBeLessThanOrEqual(45);
});

it('never splits a picture that needs all of its entries', () => {
  const stages = Array.from({ length: 5 }, () => ({
    name: 'Water rises',
    say: 'It rises into the air above the wide and salty sea and so on.'.slice(0, 60)
  }));
  const cycle = sceneSchema.parse({
    scene: 'cycle',
    say: 'Water goes round. '.repeat(13).trim(),
    title: 'Water',
    stages
  });

  expect(pagesOf([cycle])).toHaveLength(1);
});
