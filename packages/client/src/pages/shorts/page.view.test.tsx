import { catalogs } from '@study/localization';
import type { Short, ShortId, ShortRequest } from '@study/server/api';
import { StudyError } from '@study/server/api';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

const request: ShortRequest = {
  id: 'request-1',
  topic: 'The Moon',
  inputs: [],
  style: 'storybook',
  status: 'failed',
  errorKind: 'rate_limited',
  createdAt: 1n
};

const short = (id: bigint): Short => ({
  ...request,
  id: id as ShortId,
  requestId: request.id,
  title: `Tides ${id}`,
  language: 'english',
  part: Number(id),
  parts: 3,
  leftOut: 0,
  status: 'ready',
  errorKind: null,
  transcript: 'The Moon pulls the sea.',
  question: { question: `What pulls tide ${id}?`, options: ['The Moon', 'The wind'], answer: 1 },
  durationMs: 24_000,
  bytes: 2_000_000,
  voiced: false
});

test('shows the space shorts take and asks about the first of every three', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({
    'shorts.list': { items: [short(3n), short(2n), short(1n)], next: null },
    'shorts.storage': { count: 3, bytes: 6_000_000 },
    'shorts.poster': new Uint8Array(),
    'shorts.video': new Uint8Array()
  });

  await page.open('/practice/shorts');
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText('What pulls tide 3?')).toBeInTheDocument();
  expect(main.queryByText('What pulls tide 2?')).toBeNull();
  expect(main.getByText('3 shorts, 6 MB')).toBeVisible();
});

const copy = catalogs.english;

const media = {
  'shorts.poster': new Uint8Array(),
  'shorts.video': new Uint8Array()
};

const newestFirst = (newest: bigint, oldest: bigint) =>
  Array.from({ length: Number(newest - oldest) + 1 }, (_, index) => short(newest - BigInt(index)));

/** Scrolls slides into view, which jsdom has no layout to do. */
function scrollableFeed() {
  const observers = new Set<(slide: Element) => void>();

  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly notify: (slide: Element) => void;

      constructor(report: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
        this.notify = (target) => report([{ target, isIntersecting: true }]);
        observers.add(this.notify);
      }

      observe() {}

      unobserve() {}

      disconnect() {
        observers.delete(this.notify);
      }
    }
  );

  return (target: string | HTMLElement) => {
    const slide =
      typeof target === 'string' ? screen.getByRole('article', { name: target }) : target;

    act(() => {
      for (const notify of observers) notify(slide);
    });
  };
}

test('asks once for older shorts that fail to load, and offers to try again', async ({
  page,
  rpc,
  expect
}) => {
  const asked: unknown[] = [];
  let broken = true;

  rpc.given(media);
  rpc.handle({
    'shorts.list': ({ before }) => {
      if (before === undefined) return { items: [short(5n), short(4n)], next: 4n as ShortId };

      asked.push(before);

      if (broken) throw new StudyError('invalid_input', 'Unreadable page');

      return { items: [short(3n)], next: null };
    }
  });

  const { user } = page;

  await page.open('/practice/shorts');
  const failure = () => screen.findByRole('article', { name: copy.ShortsOlderError });

  await failure();
  expect(asked).toEqual([4n]);

  // A committed change reloads the feed, which is worth one more try.
  await rpc.update({ 'shorts.requests': [] });
  await failure();
  expect(asked).toEqual([4n, 4n]);

  broken = false;
  await user.click(within(await failure()).getByRole('button', { name: copy.Retry }));

  expect(await screen.findByRole('article', { name: 'Tides 3' })).toBeVisible();
  expect(asked).toEqual([4n, 4n, 4n]);
  expect(screen.queryByRole('article', { name: copy.ShortsOlderError })).toBeNull();
});

test('holds the videos of no more than two shorts', async ({ page, rpc, expect }) => {
  const scrollTo = scrollableFeed();

  rpc.given({ ...media, 'shorts.list': { items: newestFirst(9n, 1n), next: null } });
  await page.open('/practice/shorts');
  await screen.findByRole('article', { name: 'Tides 9' });

  const held = (kind: string) =>
    rpc.queryClient
      .getQueryCache()
      .getAll()
      .filter(({ queryKey, ...query }) => queryKey[0] === kind && query.observers.length > 0)
      .map(({ queryKey }) => queryKey[1]);

  for (const id of [8, 7, 6, 5]) scrollTo(`Tides ${id}`);

  await waitFor(() => expect(held('short-video').toSorted()).toEqual(['4', '5']));
  expect(held('short-poster').length).toBeLessThanOrEqual(5);
});

test('holds and loads only what is near the slide on screen, however many shorts there are', async ({
  page,
  rpc,
  expect
}) => {
  const scrollTo = scrollableFeed();
  const asked: bigint[] = [];

  videoAddresses();
  rpc.given({ ...media, 'shorts.list': { items: newestFirst(200n, 1n), next: null } });
  rpc.handle({
    'shorts.video': ({ id }) => {
      asked.push(id);

      return new Uint8Array();
    }
  });
  await page.open('/practice/shorts');
  await waitFor(() => expect(asked.toSorted()).toEqual([199n, 200n]));

  // Slides stay in place, so they are looked up once: finding one by name reads all of them.
  const shorts = screen.getAllByRole('article', { name: /^Tides/ });

  for (const slide of shorts.slice(1, 42)) scrollTo(slide);

  await waitFor(() => expect(asked.slice(2).toSorted()).toEqual([158n, 159n]));
  expect(screen.getAllByRole('article').length).toBeGreaterThan(200);
  expect(document.querySelectorAll('video').length).toBeLessThanOrEqual(5);
  expect(
    screen.getAllByRole('button', { name: copy.ShortsDelete, hidden: true }).length
  ).toBeLessThanOrEqual(5);
});

test('stays where it was when the short being watched is deleted', async ({
  page,
  rpc,
  expect
}) => {
  const scrollTo = scrollableFeed();
  const shorts = newestFirst(9n, 1n);

  rpc.given({ ...media, 'shorts.list': { items: shorts, next: null } });
  await page.open('/practice/shorts');
  await screen.findByRole('article', { name: 'Tides 9' });
  scrollTo('Tides 5');

  await rpc.update({
    'shorts.list': { items: shorts.filter(({ id }) => id !== 5n), next: null }
  });

  await waitFor(() => expect(screen.queryByRole('article', { name: 'Tides 5' })).toBeNull());
  const reachable = screen
    .getAllByRole('article')
    .filter((slide) => slide.querySelector('.ui-shorts-stage:not([inert])'));

  expect(reachable).toEqual([screen.getByRole('article', { name: 'Tides 4' })]);
});

test('leaves out the space of all subjects while one is chosen', async ({ page, rpc, expect }) => {
  rpc.given({
    ...media,
    'shorts.list': { items: [short(1n)], next: null },
    'shorts.storage': { count: 3, bytes: 6_000_000 }
  });
  await page.open('/practice/shorts?project=1');

  expect(await screen.findByRole('article', { name: 'Tides 1' })).toBeInTheDocument();
  expect(screen.queryByText(/6 MB/u)).toBeNull();
});

test('says that the shorts being written could not be loaded', async ({ page, rpc, expect }) => {
  rpc.handle({
    'shorts.requests': () => {
      throw new StudyError('invalid_input', 'Unreadable requests');
    }
  });

  await page.open('/practice/shorts');

  expect(await screen.findByText(copy.ShortsLoadError)).toBeVisible();
  expect(screen.queryByText(copy.ShortsEmptyTitle)).toBeNull();
  rpc.given({ 'shorts.requests': [request] });
  await page.user.click(screen.getByRole('button', { name: copy.Retry }));
  expect(await screen.findByText(copy.ShortsWritingFailed)).toBeVisible();
});

test.for([
  { status: 'failed', button: copy.Retry, procedure: 'shorts.retry' },
  { status: 'failed', button: copy.ShortsDiscard, procedure: 'shorts.deleteRequest' },
  { status: 'writing', button: copy.PracticeGenerationStopShort, procedure: 'shorts.deleteRequest' }
] as const)(
  '$button on a $status request reaches $procedure and says when it did not work',
  async ({ status, button, procedure }, { page, rpc, expect }) => {
    const asked: unknown[] = [];

    rpc.given({ 'shorts.requests': [{ ...request, status }], 'workflows.agentProgress': [] });
    rpc.handle({
      [procedure]: (input: unknown) => {
        asked.push(input);

        throw new StudyError('invalid_input', 'Already finished');
      }
    });
    await page.open('/practice/shorts');
    const slide = within(await screen.findByRole('article', { name: request.topic }));

    expect(slide.getByText(request.topic)).toBeVisible();
    await page.user.click(slide.getByRole('button', { name: button }));

    expect(await slide.findByText(copy.ActionError)).toBeVisible();
    expect(asked).toEqual([{ requestId: request.id }]);
  }
);

const undrawn = { durationMs: null, bytes: null } as const;

test('draws a failed short again in its own style', async ({ page, rpc, expect }) => {
  const asked: unknown[] = [];
  const failed = { ...short(1n), ...undrawn, status: 'failed', errorKind: 'internal' } as const;

  rpc.given({ 'shorts.list': { items: [failed], next: null } });
  rpc.handle({
    'shorts.redraw': (input) => {
      asked.push(input);

      throw new StudyError('invalid_input', 'Busy');
    }
  });
  await page.open('/practice/shorts');
  await page.user.click(await screen.findByRole('button', { name: copy.ShortsDrawAgain }));

  expect(await screen.findByText(copy.ActionError)).toBeVisible();
  expect(asked).toEqual([{ id: 1n, style: 'storybook' }]);
});

test.for([
  { state: 'is drawn again', status: 'rendering', errorKind: null, note: copy.ShortsRedrawing },
  {
    state: 'could not be drawn again',
    status: 'ready',
    errorKind: 'internal',
    note: copy.ShortsRedrawFailed
  }
] as const)(
  'keeps the earlier video playable while a short $state',
  async ({ status, errorKind, note }, { page, rpc, expect }) => {
    rpc.given({
      ...media,
      'shorts.list': { items: [{ ...short(1n), status, errorKind }], next: null }
    });
    await page.open('/practice/shorts');

    expect(await screen.findByText(note)).toBeVisible();
    expect(screen.getByRole('button', { name: copy.ShortsPlay })).toBeInTheDocument();
  }
);

test('says after the last short how many were left out', async ({ page, rpc, expect }) => {
  rpc.given({
    ...media,
    'shorts.list': { items: [short(2n), { ...short(1n), leftOut: 12 }], next: null }
  });
  await page.open('/practice/shorts');

  expect(await screen.findByText(/Left out here: 12 shorts/u)).toBeVisible();
  expect(screen.getAllByText(/Left out/u)).toHaveLength(1);
});

/** Gives loaded videos an address, which jsdom cannot. */
function videoAddresses() {
  let made = 0;

  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => `blob:short-${++made}`;

      static override revokeObjectURL = () => {};
    }
  );
}

/** The videos playing now; jsdom has no media of its own. */
function playingVideos() {
  const playing = new Set<HTMLMediaElement>();

  videoAddresses();

  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    return !playing.has(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement
  ) {
    playing.add(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    playing.delete(this);
  });

  return playing;
}

test('holds the video while shorts are being asked for', async ({ page, rpc, expect }) => {
  const playing = playingVideos();

  rpc.given({
    ...media,
    'auth.status': { signedIn: true, email: null, sharing: true },
    'shorts.availability': { available: true },
    'shorts.list': { items: [short(1n)], next: null }
  });
  await page.open('/practice/shorts?project=1');
  await waitFor(() => expect(playing.size).toBe(1));

  await page.user.click(await screen.findByRole('button', { name: copy.ShortsCreate }));
  await screen.findByRole('dialog');
  expect(playing.size).toBe(0);

  await page.user.keyboard('{Escape}');
  await waitFor(() => expect(playing.size).toBe(1));
});

test('says that a video cannot be played, and offers to load it again', async ({
  page,
  rpc,
  expect
}) => {
  videoAddresses();
  rpc.given({ ...media, 'shorts.list': { items: [short(1n)], next: null } });
  await page.open('/practice/shorts');
  await waitFor(() => expect(document.querySelector('video[src]')).not.toBeNull());

  fireEvent.error(document.querySelector('video')!);
  expect(await screen.findByText(copy.ShortsVideoError)).toBeVisible();

  await page.user.click(screen.getByRole('button', { name: copy.Retry }));
  await waitFor(() => expect(document.querySelector('video[src]')).not.toBeNull());
  expect(screen.queryByText(copy.ShortsVideoError)).toBeNull();
});

test('closes the dialog of a deleted short and leaves the focus in the feed', async ({
  page,
  rpc,
  expect
}) => {
  let shorts = [short(2n), short(1n)];

  rpc.given(media);
  rpc.handle({
    'shorts.list': () => ({ items: shorts, next: null }),
    'shorts.delete': ({ id }) => {
      shorts = shorts.filter((kept) => kept.id !== id);

      return true;
    }
  });
  await page.open('/practice/shorts');
  const slide = within(await screen.findByRole('article', { name: 'Tides 2' }));

  await page.user.click(slide.getByRole('button', { name: copy.ShortsDelete }));
  const dialog = within(await screen.findByRole('dialog'));

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));
  await waitFor(() => expect(screen.queryByRole('article', { name: 'Tides 2' })).toBeNull());

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByRole('feed')).toHaveFocus());
});

test('forgets a failed deletion when its dialog is opened again', async ({ page, rpc, expect }) => {
  rpc.given({ ...media, 'shorts.list': { items: [short(1n)], next: null } });
  rpc.handle({
    'shorts.delete': () => {
      throw new StudyError('invalid_input', 'Busy');
    }
  });
  await page.open('/practice/shorts');
  const open = async () => {
    await page.user.click(await screen.findByRole('button', { name: copy.ShortsDelete }));

    return within(await screen.findByRole('dialog'));
  };
  const dialog = await open();

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));
  expect(await dialog.findByText(copy.ShortsDeleteError)).toBeVisible();
  await page.user.click(dialog.getByRole('button', { name: copy.Cancel }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: copy.ShortsDelete })).toHaveFocus();

  await open();
  expect(screen.queryByText(copy.ShortsDeleteError)).toBeNull();
});

test('moves the focus to the message left when the only short is deleted', async ({
  page,
  rpc,
  expect
}) => {
  let shorts = [short(1n)];

  rpc.given(media);
  rpc.handle({
    'shorts.list': () => ({ items: shorts, next: null }),
    'shorts.delete': () => {
      shorts = [];

      return true;
    }
  });
  await page.open('/practice/shorts');
  await page.user.click(await screen.findByRole('button', { name: copy.ShortsDelete }));
  const dialog = within(await screen.findByRole('dialog'));

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));

  const message = await screen.findByRole('heading', { name: copy.ShortsEmptyTitle });

  await waitFor(() => expect(message).toHaveFocus());
});

test('never offers to delete the next short when the one asked about goes', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ ...media, 'shorts.list': { items: [short(2n), short(1n)], next: null } });
  await page.open('/practice/shorts');
  const slide = within(await screen.findByRole('article', { name: 'Tides 2' }));

  await page.user.click(slide.getByRole('button', { name: copy.ShortsDelete }));
  await screen.findByRole('dialog');
  await rpc.update({ 'shorts.list': { items: [short(1n)], next: null } });

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByRole('feed')).toHaveFocus());
});
