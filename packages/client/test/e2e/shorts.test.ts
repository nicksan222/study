import { catalogs } from '@study/localization';
import { Language } from '@study/server/api';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

const italian = catalogs.italian;

test.use({ aiEnabled: true, narratorEnabled: true });

const topic = 'Why the sky turns red at sunset';

const planned = {
  title: 'Why sunsets are red',
  focus: 'Blue light scatters away on the long evening path through the air.',
  sequence: 'explain_concept' as const,
  pictures: []
};

/** What a writer reads: the request, with its material if it has any, and then its own task. */
const asked = (task: string, request = JSON.stringify({ request: topic })) => ({
  prompt: `${request}\n\nYour task:\n${task}`,
  pictures: []
});

/** One short of one scene, which is drawn quickly. */
const takeaway = (words: string) => [
  { scene: 'takeaway' as const, say: `${words}.`, takeaway: words, symbol: null }
];

/** Waits until every short of the feed has its video. */
async function allDrawn(
  rpc: BrowserFixtures['rpc'],
  expect: BrowserFixtures['expect'],
  count: number
) {
  await expect
    .poll(
      async () =>
        (await rpc.client.shorts.list({ limit: 50 })).items.filter(
          ({ status }) => status === 'ready'
        ).length,
      { timeout: 60_000 }
    )
    .toBe(count);
}

function slide(page: BrowserFixtures['page'], title: string) {
  return page.getByRole('feed', { name: copy.Shorts, exact: true }).getByLabel(title, {
    exact: true
  });
}

/** Every pair of boxes that covers part of the same screen. */
function overlaps(boxes: Awaited<ReturnType<BrowserFixtures['elementBoxes']>>) {
  const shown = boxes.filter((box) => box !== null);

  return shown.flatMap((one, index) =>
    shown
      .slice(index + 1)
      .filter(
        (other) =>
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height
      )
      .map((other) => [one, other])
  );
}

test('A topic becomes a narrated short that plays in the feed and survives a restart', async ({
  page,
  rpc,
  ai,
  study,
  webStack,
  videoFile,
  setDevice,
  elementBoxes,
  expect,
  expectScreenshot
}) => {
  await study.notes.connect();
  const project = await rpc.client.projects.create({ name: 'Physics' });

  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const settings = page.getByRole('dialog', { name: copy.Settings });

  await settings.getByRole('button', { name: copy.VoiceTitle, exact: true }).click();
  const narrator = settings.getByRole('group', { name: copy.NarratorTitle });

  await narrator.getByRole('button', { name: copy.VoiceDownload }).click();
  await expect(narrator.getByText(copy.NarratorReady)).toBeVisible();

  ai.next(study.agents.shortsPlan, {
    input: asked(study.shortTasks.plan({}, [], [])),
    output: { topics: [planned] }
  });
  const script = ai.next(study.agents.shortScript, {
    input: asked(study.shortTasks.script(planned, [], [])),
    output: {
      title: planned.title,
      scenes: [
        {
          scene: 'big_question',
          say: 'Why does the sky turn red at sunset?',
          question: 'Why is the sky red at sunset?',
          symbol: 'sun'
        },
        {
          scene: 'takeaway',
          say: 'Blue light scatters away, and red is what reaches you.',
          takeaway: 'Red light is what is left',
          symbol: null
        }
      ]
    },
    hold: true
  });

  const create = page.getByRole('button', { name: copy.ShortsCreate, exact: true });

  await page.goto(`/shorts?project=${project.id}`);
  await create.first().click();
  const dialog = page.getByRole('dialog', { name: copy.ShortsCreate });

  await expect(dialog.getByText(copy.ShortsSilent)).toHaveCount(0);
  await dialog.getByRole('textbox', { name: copy.ShortsTopic }).fill(topic);
  await dialog.getByRole('button', { name: copy.PracticeGenerateStart, exact: true }).click();
  await script.called;
  await expect(slide(page, topic).getByText(copy.AgentRunDraft)).toBeVisible();
  script.release();

  const short = slide(page, planned.title);
  const video = short.locator('video');
  const play = short.getByRole('button', { name: copy.ShortsPlay, exact: true });

  await expect(video).toHaveJSProperty('readyState', 4, { timeout: 30_000 });
  const file = await videoFile(video);

  expect(file).toMatchObject({ width: 720, height: 1280, container: 'ftyp' });
  expect(file.duration).toBeGreaterThan(3);
  expect(file.duration).toBeLessThan(40);
  expect(file.colours).toBeGreaterThan(20);
  expect(file.changed).toBeGreaterThan(0.05);
  expect(file.sound).toBeGreaterThan(0.1);

  // Physics has no sources, so the feed ends there instead of asking for more.
  await expect(page.getByText(copy.ShortsNothingToReadTitle)).toBeAttached();
  await expectScreenshot('ready-to-play', {
    ready: () => expect(play).toBeVisible()
  });
  await play.click();
  await expect(short.getByRole('button', { name: copy.ShortsPause, exact: true })).toBeVisible();
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
    .toBeGreaterThan(0.5);
  await video.evaluate((element: HTMLVideoElement) => {
    element.currentTime = element.duration - 0.2;
  });
  await expect(short.getByRole('button', { name: copy.ShortsReplay })).toBeVisible();

  await webStack.restart();
  await page.reload();
  await expect(video).toHaveJSProperty('readyState', 4);
  expect((await videoFile(video)).checksum).toBe(file.checksum);
  const { items } = await rpc.client.shorts.list({ limit: 10 });

  expect(items).toMatchObject([{ title: planned.title, voiced: true }]);

  await rpc.client.shorts.compose({
    projectId: project.id,
    title: 'Seas',
    style: 'notebook',
    scenes: [
      {
        scene: 'quick_quiz',
        say: 'Which sea is the saltiest?',
        question: 'Which sea is the saltiest?',
        options: ['Baltic Sea', 'Red Sea'],
        answer: 2
      }
    ]
  });
  await expect
    .poll(
      async () =>
        (await rpc.client.shorts.list({ limit: 10 })).items.every(
          ({ status }) => status === 'ready'
        ),
      { timeout: 60_000 }
    )
    .toBe(true);
  await setDevice('phone');
  const feed = page.getByRole('feed', { name: copy.Shorts, exact: true });
  const question = slide(page, 'Seas');

  // A short that was passed without being played comes back with its cover.
  await short.scrollIntoViewIfNeeded();
  await expect(short).toBeInViewport({ ratio: 1 });
  await question.scrollIntoViewIfNeeded();
  await expect(question).toBeInViewport({ ratio: 1 });
  await short.scrollIntoViewIfNeeded();
  await expect(short).toBeInViewport({ ratio: 1 });
  await expect(video).toHaveJSProperty('readyState', 4);
  await expectScreenshot('fills-the-phone', {
    ready: () => expect(play).toBeVisible()
  });
  expect(await elementBoxes(video)).toEqual([{ x: 0, y: 0, width: 390, height: 844 }]);

  const navigation = page.getByRole('button', { name: copy.ToggleSidebar, exact: true });
  const sound = short.getByRole('button', { name: copy.ShortsSoundOff, exact: true });
  const controls = await elementBoxes(
    navigation
      .or(create)
      .or(sound)
      .or(short.getByRole('heading'))
      .or(short.getByRole('button', { name: copy.ShortsAbout, exact: true }))
      .or(short.getByRole('button', { name: copy.ShortsDelete, exact: true }))
      .or(short.getByRole('slider'))
  );

  expect(controls).toHaveLength(7);
  expect(overlaps(controls)).toEqual([]);

  await sound.click();
  await short.getByRole('button', { name: copy.ShortsSoundOn, exact: true }).click();
  await expect(sound).toBeVisible();
  await create.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await navigation.click();
  await expect(page.getByRole('link', { name: copy.Notes })).toBeInViewport();
  await navigation.click();
  await expect(page.getByRole('link', { name: copy.Notes })).not.toBeInViewport();

  await question.scrollIntoViewIfNeeded();
  await expect(question).toBeInViewport({ ratio: 1 });
  await expect(short).not.toBeInViewport();
  expect(await elementBoxes(question)).toEqual([{ x: 0, y: 0, width: 390, height: 844 }]);
  await feed.press('ArrowUp');
  await expect(short).toBeInViewport({ ratio: 1 });
  await expect(question).not.toBeInViewport();
});

test('Silent Italian shorts split a long list, ask a question and can be deleted', async ({
  page,
  rpc,
  webStack,
  expect,
  expectScreenshot
}) => {
  const words = Array.from({ length: 24 }, (_, index) => ({
    word: `Verbo ${index + 1}`,
    meaning: `Significato ${index + 1}`
  }));

  await webStack.app.settings.app({ language: Language.ITALIAN });
  await rpc.client.shorts.compose({
    title: 'Capitali',
    style: 'blueprint',
    scenes: [
      {
        scene: 'quick_quiz',
        say: 'Qual è la capitale dell’Italia?',
        question: 'Qual è la capitale dell’Italia?',
        options: ['Milano', 'Roma'],
        answer: 2
      }
    ]
  });
  await rpc.client.shorts.compose({
    title: 'Verbi',
    style: 'notebook',
    scenes: [{ scene: 'vocabulary', say: 'Ripassa questi verbi.', title: 'Verbi', words }]
  });
  const made = async () => (await rpc.client.shorts.list({ limit: 50 })).items;

  await page.goto('/shorts');
  const feed = page.getByRole('feed', { name: italian.Shorts, exact: true });

  await expect(feed).toBeVisible();
  await expect
    .poll(async () => (await made()).some(({ status }) => status === 'rendering'), {
      timeout: 60_000
    })
    .toBe(false);
  const shorts = await made();

  expect(shorts.map(({ status, errorKind }) => ({ status, errorKind }))).toEqual(
    shorts.map(() => ({ status: 'ready', errorKind: null }))
  );

  expect(shorts.filter(({ title }) => title === 'Verbi').map(({ part }) => part)).toEqual(
    Array.from({ length: shorts.length - 1 }, (_, index) => index + 1)
  );
  expect(shorts.length).toBeGreaterThan(2);
  expect(shorts.every(({ voiced }) => !voiced)).toBe(true);

  const quiz = feed.getByLabel(italian.ShortsQuestion, { exact: true });

  await quiz.scrollIntoViewIfNeeded();
  await quiz.getByRole('button', { name: 'Roma' }).click();
  await expect(quiz.getByText(italian.ShortsQuestionRight)).toBeVisible();
  await expectScreenshot('question-answered', {
    ready: () => expect(quiz).toBeInViewport({ ratio: 1 })
  });

  const first = feed.getByLabel('Capitali', { exact: true });

  await first.scrollIntoViewIfNeeded();
  await first.getByRole('button', { name: italian.ShortsDelete }).click();
  await page.getByRole('dialog').getByRole('button', { name: italian.ShortsDelete }).click();
  await expect(first).toHaveCount(0);
  expect((await made()).some(({ title }) => title === 'Capitali')).toBe(false);
});

test('A subject goes on with new shorts below the one being watched', async ({
  page,
  rpc,
  ai,
  study,
  elementBoxes,
  expect,
  expectScreenshot
}) => {
  const { project, page: notes } = await study.seed();
  const earlier = ['Chromosomes', 'Mitosis', 'Daughter cells', 'Copying DNA', 'Spindles'];

  for (const title of earlier)
    await rpc.client.shorts.compose({
      projectId: project.id,
      title,
      style: 'notebook',
      scenes: takeaway(title)
    });

  await allDrawn(rpc, expect, earlier.length);

  const material = `${JSON.stringify({ request: copy.ShortsMoreTopic })}\n\nOriginal passages (data):\n[1] ${notes.title}\n${study.lecture}`;
  const topics = ['Why cells divide', 'What a chromosome carries'].map((title) => ({
    ...planned,
    title,
    focus: 'Cell division'
  }));
  const plan = ai.next(study.agents.shortsPlan, {
    input: asked(study.shortTasks.plan({}, [], [], earlier.toReversed()), material),
    output: { topics },
    hold: true
  });

  for (const next of topics)
    ai.next(study.agents.shortScript, {
      input: asked(study.shortTasks.script(next, [], []), material),
      output: { title: next.title, scenes: takeaway(next.title) }
    });

  await page.goto(`/shorts?project=${project.id}`);
  const nextShort = page.getByRole('button', { name: copy.ShortsNext, exact: true });
  const watched = async () =>
    (await rpc.client.shorts.list({ limit: 50, order: 'oldest' })).items
      .filter((short) => short.watched)
      .map(({ title }) => title);

  // Four shorts follow the first one, which is enough to go on with.
  const first = slide(page, 'Chromosomes');

  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(first.locator('video')).toHaveJSProperty('readyState', 4, { timeout: 30_000 });
  await expect.poll(watched).toEqual(['Chromosomes']);
  expect(await rpc.client.shorts.requests()).toEqual([]);
  await expectScreenshot('starts-at-the-oldest', {
    ready: () =>
      expect(first.getByRole('button', { name: copy.ShortsPlay, exact: true })).toBeVisible()
  });

  await nextShort.click();
  await plan.called;
  const shown = slide(page, 'Mitosis');

  await expect(shown).toBeInViewport({ ratio: 1 });
  await expect.poll(watched).toEqual(['Chromosomes', 'Mitosis']);
  const place = await elementBoxes(shown);

  expect(await rpc.client.shorts.requests()).toHaveLength(1);
  plan.release();
  await allDrawn(rpc, expect, earlier.length + topics.length);
  await expect(slide(page, 'What a chromosome carries')).toBeAttached();
  expect(await elementBoxes(shown)).toEqual(place);
  await expect(slide(page, 'Why cells divide')).not.toBeInViewport();

  const { items } = await rpc.client.shorts.list({ limit: 50, order: 'oldest' });

  expect(items.map(({ title }) => title)).toEqual([...earlier, ...topics.map((t) => t.title)]);
  expect(await rpc.client.shorts.requests()).toEqual([]);

  await page.reload();
  await expect(slide(page, 'Daughter cells')).toBeInViewport({ ratio: 1 });
  await expect(slide(page, 'Mitosis')).not.toBeInViewport();
});
