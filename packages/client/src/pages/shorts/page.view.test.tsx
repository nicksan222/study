import { catalogs } from '@study/localization';
import type { ProjectId } from '@study/server/api';
import { StudyError } from '@study/server/api';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';
import {
  requestFixture,
  shortFixture,
  shortsLibrary,
  singleShorts
} from '#client/test/shorts-library.ts';

const copy = catalogs.english;

const media = {
  'shorts.poster': new Uint8Array(),
  'shorts.video': new Uint8Array()
};

const request = requestFixture();

const connected = { 'auth.status': { signedIn: true, email: null, sharing: true } } as const;

/** What the AI models settings read when a notice opens them over the page. */
const aiSettings = {
  'settings.availableModels': { models: [] },
  'settings.refreshModelCatalog': { apiAvailable: true, chatAvailable: true }
};

/** Shorts of one request, whose highest number plays first. */
const parts = (first: number, last: number) =>
  singleShorts(last, first, { requestId: request.id }).toReversed();

test('shows the space shorts take and a question among them', async ({ page, rpc, expect }) => {
  rpc.given({ ...media, 'shorts.storage': { count: 3, bytes: 6_000_000 } });
  rpc.handle(shortsLibrary(parts(3, 1)).handlers);

  await page.open('/shorts');
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText('What pulls tide 3?')).toBeInTheDocument();
  expect(main.getByText('3 shorts, 6 MB')).toBeVisible();
});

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

  return (title: string) => {
    const slide = screen.getByRole('article', { name: title });

    act(() => {
      for (const notify of observers) notify(slide);
    });
  };
}

/** The slides that can be used now: only ever the one on screen. */
const reachable = () =>
  screen
    .getAllByRole('article')
    .filter((slide) => slide.querySelector('.ui-shorts-stage:not([inert])'));

test('asks once for older shorts that fail to load, and offers to try again', async ({
  page,
  rpc,
  expect
}) => {
  const asked: unknown[] = [];
  const { handlers } = shortsLibrary(
    singleShorts(1, 9).map((short) => ({ ...short, watched: short.id < 4n }))
  );
  let broken = true;

  rpc.given(media);
  rpc.handle({
    ...handlers,
    'shorts.list': (input) => {
      if (input.before !== undefined) {
        asked.push(input.before);

        if (broken) throw new StudyError('invalid_input', 'Unreadable page');
      }

      return handlers['shorts.list'](input);
    }
  });

  const { user } = page;

  await page.open('/shorts?project=1');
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
  expect(reachable()).toEqual([screen.getByRole('article', { name: 'Tides 4' })]);
});

test('holds and loads only what is near the slide on screen, however many shorts there are', async ({
  page,
  rpc,
  expect
}) => {
  const scrollTo = scrollableFeed();
  const asked: bigint[] = [];

  videoAddresses();
  rpc.given(media);
  rpc.handle({
    ...shortsLibrary(parts(20, 1)).handlers,
    'shorts.video': ({ id }) => {
      asked.push(id);

      return new Uint8Array();
    }
  });
  await page.open('/shorts');
  await waitFor(() => expect(asked.toSorted()).toEqual([19n, 20n]));

  for (const { title } of parts(19, 8)) scrollTo(title);

  await waitFor(() => expect(asked.slice(2).toSorted()).toEqual([7n, 8n]));
  expect(screen.getAllByRole('article').length).toBeGreaterThan(20);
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
  const shorts = parts(9, 1);
  const library = shortsLibrary(shorts);

  rpc.given(media);
  rpc.handle(library.handlers);
  await page.open('/shorts');
  await screen.findByRole('article', { name: 'Tides 9' });
  scrollTo('Tides 5');

  library.set(shorts.filter(({ id }) => id !== 5n));
  await rpc.update({});

  await waitFor(() => expect(screen.queryByRole('article', { name: 'Tides 5' })).toBeNull());

  expect(reachable()).toEqual([screen.getByRole('article', { name: 'Tides 4' })]);
});

test('leaves out the space of all subjects while one is chosen', async ({ page, rpc, expect }) => {
  rpc.given({ ...media, 'shorts.storage': { count: 3, bytes: 6_000_000 } });
  rpc.handle(shortsLibrary([shortFixture(1)]).handlers);
  await page.open('/shorts?project=1');

  expect(await screen.findByRole('article', { name: 'Tides 1' })).toBeInTheDocument();
  expect(screen.queryByText(/6 MB/u)).toBeNull();
});

test('says that the shorts being written could not be loaded', async ({ page, rpc, expect }) => {
  rpc.handle({
    'shorts.requests': () => {
      throw new StudyError('invalid_input', 'Unreadable requests');
    }
  });

  await page.open('/shorts');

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

    rpc.given({
      ...connected,
      'shorts.requests': [{ ...request, status }],
      'workflows.agentProgress': []
    });
    rpc.handle({
      [procedure]: (input: unknown) => {
        asked.push(input);

        throw new StudyError('invalid_input', 'Already finished');
      }
    });
    await page.open('/shorts');
    const slide = within(await screen.findByRole('article', { name: request.topic }));

    expect(slide.getByText(request.topic)).toBeVisible();
    await page.user.click(slide.getByRole('button', { name: button }));

    expect(await slide.findByText(copy.ActionError)).toBeVisible();
    expect(asked).toEqual([{ requestId: request.id }]);
  }
);

test.for([
  ['english', 'auth', 'AiFailureAuth'],
  ['italian', 'config', 'AiFailureConfig'],
  ['english', 'model_unavailable', 'AiFailureModelUnavailable'],
  ['english', 'rate_limited', 'AiFailureRateLimited']
] as const)(
  'shorts stopped in %s by %s name the cause and open the AI settings over the feed',
  async ([locale, errorKind, reason], { page, rpc, expect }) => {
    const words = catalogs[locale];

    rpc.given({ ...connected, ...aiSettings, 'shorts.requests': [{ ...request, errorKind }] });
    const { router } = await page.open('/shorts', { locale });
    const slide = within(await screen.findByRole('article', { name: request.topic }));

    expect(slide.getByText(words[reason])).toBeVisible();
    await waitFor(() => expect(slide.getByRole('button', { name: words.Retry })).toBeEnabled());
    await page.user.click(slide.getByRole('button', { name: words.AiReadinessOpenSettings }));

    expect(await screen.findByRole('dialog', { name: words.Settings })).toBeVisible();
    await page.user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.pathname).toBe('/shorts');
  }
);

test('shorts the model could not write are not said to be exercises', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({
    ...connected,
    'shorts.requests': [{ ...request, errorKind: 'invalid_input' }]
  });
  await page.open('/shorts');
  const slide = within(await screen.findByRole('article', { name: request.topic }));

  expect(slide.getByText(copy.ShortsFailureInvalidInput)).toBeVisible();
  expect(slide.queryByRole('button', { name: copy.AiReadinessOpenSettings })).toBeNull();
});

test('a failed request waits for an AI provider to be tried again, and can be discarded', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ 'shorts.requests': [{ ...request, errorKind: 'transient' }] });
  await page.open('/shorts');
  const slide = within(await screen.findByRole('article', { name: request.topic }));

  expect(await slide.findByText(copy.AiReadinessSetup)).toBeVisible();
  expect(slide.getByRole('button', { name: copy.Retry })).toBeDisabled();
  expect(slide.getByRole('button', { name: copy.ShortsDiscard })).toBeEnabled();
  expect(slide.getAllByRole('button', { name: /Open Settings/u })).toHaveLength(1);
});

test('a refused retry says that the connection ended and leads to the settings', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({
    ...connected,
    'shorts.requests': [{ ...request, errorKind: 'internal' }]
  });
  rpc.handle({
    'shorts.retry': () => {
      throw new StudyError('auth', 'Connect an account');
    }
  });
  await page.open('/shorts');
  const slide = within(await screen.findByRole('article', { name: request.topic }));

  await waitFor(() => expect(slide.getByRole('button', { name: copy.Retry })).toBeEnabled());
  await page.user.click(slide.getByRole('button', { name: copy.Retry }));

  expect(await slide.findByText(copy.AiFailureAuth)).toBeVisible();
  expect(slide.getByRole('button', { name: copy.AiReadinessOpenSettings })).toBeEnabled();
});

test('draws a failed short again in its own style', async ({ page, rpc, expect }) => {
  const asked: unknown[] = [];
  const failed = {
    ...shortFixture(1),
    status: 'failed',
    errorKind: 'internal',
    durationMs: null,
    bytes: null
  } as const;

  rpc.handle({
    ...shortsLibrary([failed]).handlers,
    'shorts.redraw': (input) => {
      asked.push(input);

      throw new StudyError('invalid_input', 'Busy');
    }
  });
  await page.open('/shorts');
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
    rpc.given(media);
    rpc.handle(shortsLibrary([shortFixture(1, { status, errorKind })]).handlers);
    await page.open('/shorts');

    expect(await screen.findByText(note)).toBeVisible();
    expect(screen.getByRole('button', { name: copy.ShortsPlay })).toBeInTheDocument();
  }
);

test('says after the last short how many were left out', async ({ page, rpc, expect }) => {
  rpc.given(media);
  rpc.handle(shortsLibrary([shortFixture(2), shortFixture(1, { leftOut: 12 })]).handlers);
  await page.open('/shorts');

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

  rpc.given({ ...media, 'auth.status': { signedIn: true, email: null, sharing: true } });
  rpc.handle(shortsLibrary([shortFixture(1)]).handlers);
  await page.open('/shorts?project=1');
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
  rpc.given(media);
  rpc.handle(shortsLibrary([shortFixture(1)]).handlers);
  await page.open('/shorts');
  await waitFor(() => expect(document.querySelector('video[src]')).not.toBeNull());

  fireEvent.error(document.querySelector('video')!);
  expect(await screen.findByText(copy.ShortsVideoError)).toBeVisible();

  await page.user.click(screen.getByRole('button', { name: copy.Retry }));
  await waitFor(() => expect(document.querySelector('video[src]')).not.toBeNull());
  expect(screen.queryByText(copy.ShortsVideoError)).toBeNull();
});

async function openDeleteDialog(user: UserEvent, title: string) {
  const slide = within(await screen.findByRole('article', { name: title }));

  await user.click(slide.getByRole('button', { name: copy.ShortsDelete }));

  return within(await screen.findByRole('dialog'));
}

test('closes the dialog of a deleted short and leaves the focus in the feed', async ({
  page,
  rpc,
  expect
}) => {
  const library = shortsLibrary(parts(2, 1));

  rpc.given(media);
  rpc.handle({
    ...library.handlers,
    'shorts.delete': ({ id }) => {
      library.set(parts(2, 1).filter((kept) => kept.id !== id));

      return true;
    }
  });
  await page.open('/shorts');
  const dialog = await openDeleteDialog(page.user, 'Tides 2');

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));
  await waitFor(() => expect(screen.queryByRole('article', { name: 'Tides 2' })).toBeNull());

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByRole('feed')).toHaveFocus());
});

test('forgets a failed deletion when its dialog is opened again', async ({ page, rpc, expect }) => {
  rpc.given(media);
  rpc.handle({
    ...shortsLibrary([shortFixture(1)]).handlers,
    'shorts.delete': () => {
      throw new StudyError('invalid_input', 'Busy');
    }
  });
  await page.open('/shorts');
  const dialog = await openDeleteDialog(page.user, 'Tides 1');

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));
  expect(await dialog.findByText(copy.ShortsDeleteError)).toBeVisible();
  await page.user.click(dialog.getByRole('button', { name: copy.Cancel }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: copy.ShortsDelete })).toHaveFocus();

  await openDeleteDialog(page.user, 'Tides 1');
  expect(screen.queryByText(copy.ShortsDeleteError)).toBeNull();
});

test('moves the focus to the message left when the only short is deleted', async ({
  page,
  rpc,
  expect
}) => {
  const library = shortsLibrary([shortFixture(1)]);

  rpc.given(media);
  rpc.handle({
    ...library.handlers,
    'shorts.delete': () => {
      library.set([]);

      return true;
    }
  });
  await page.open('/shorts');
  const dialog = await openDeleteDialog(page.user, 'Tides 1');

  await page.user.click(dialog.getByRole('button', { name: copy.ShortsDelete }));

  const message = await screen.findByRole('heading', { name: copy.ShortsEmptyTitle });

  await waitFor(() => expect(message).toHaveFocus());
});

test('never offers to delete the next short when the one asked about goes', async ({
  page,
  rpc,
  expect
}) => {
  const library = shortsLibrary(parts(2, 1));

  rpc.given(media);
  rpc.handle(library.handlers);
  await page.open('/shorts');
  await openDeleteDialog(page.user, 'Tides 2');
  library.set([shortFixture(1)]);
  await rpc.update({});

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByRole('feed')).toHaveFocus());
});

const PROJECT = 1n as ProjectId;

test('opens a subject on its first unwatched short, between the ones before and after it', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given(media);
  rpc.handle(
    shortsLibrary(singleShorts(1, 80).map((short) => ({ ...short, watched: short.id < 70n })))
      .handlers
  );
  await page.open('/shorts?project=1');

  const titles = () =>
    screen.getAllByRole('article').flatMap((slide) => {
      const name = slide.getAttribute('aria-label') ?? '';

      return name.startsWith('Tides ') ? [name] : [];
    });

  await waitFor(() => expect(titles()).toContain('Tides 69'));
  expect(reachable()).toEqual([screen.getByRole('article', { name: 'Tides 70' })]);
  expect(titles()[titles().indexOf('Tides 70') - 1]).toBe('Tides 69');
});

/** Answers the reads of a subject whose first three shorts of nine were watched. */
function halfWatched() {
  return shortsLibrary(singleShorts(1, 9).map((short) => ({ ...short, watched: short.id < 4n })))
    .handlers;
}

test('shows nothing before the shorts it opens on have loaded, then opens there', async ({
  page,
  rpc,
  expect
}) => {
  const handlers = halfWatched();
  const opening = Promise.withResolvers<void>();
  let openingReads = 0;

  rpc.given(media);
  rpc.handle({
    ...handlers,
    'shorts.list': async (input) => {
      // The first read finds where to open; the second one loads what plays from there.
      if (input.requestId !== undefined && ++openingReads === 2) await opening.promise;

      return handlers['shorts.list'](input);
    }
  });
  await page.open('/shorts?project=1');
  await waitFor(() => expect(openingReads).toBe(2));
  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(1));
  expect(screen.queryByRole('article')).toBeNull();

  opening.resolve();
  await screen.findByRole('article', { name: 'Tides 3' });
  expect(reachable()).toEqual([screen.getByRole('article', { name: 'Tides 4' })]);
});

test('offers to try again when the shorts it opens on fail to load, then opens there', async ({
  page,
  rpc,
  expect
}) => {
  const handlers = halfWatched();
  const waiting = requestFixture({ id: 'request-10', projectId: PROJECT });
  let openingReads = 0;

  rpc.given({ ...media, 'shorts.requests': [waiting] });
  rpc.handle({
    ...handlers,
    'shorts.list': (input) => {
      if (input.requestId !== undefined && ++openingReads === 2)
        throw new StudyError('invalid_input', 'Unreadable page');

      return handlers['shorts.list'](input);
    }
  });
  await page.open('/shorts?project=1');
  expect(await screen.findByText(copy.ShortsLoadError)).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();

  await page.user.click(screen.getByRole('button', { name: copy.Retry }));
  await screen.findByRole('article', { name: 'Tides 3' });
  expect(reachable()).toEqual([screen.getByRole('article', { name: 'Tides 4' })]);
});

test('asks for more while three parts of the only request are left', async ({
  page,
  rpc,
  expect
}) => {
  const scrollTo = scrollableFeed();
  let asked = 0;

  rpc.given({ ...media, ...connected });
  rpc.handle({
    ...shortsLibrary(parts(5, 1)).handlers,
    'shorts.more': () => {
      asked++;

      return { outcome: 'underway' };
    }
  });
  await page.open('/shorts?project=1');
  await screen.findByRole('article', { name: 'Tides 5' });
  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  expect(asked).toBe(0);

  scrollTo('Tides 4');
  await waitFor(() => expect(asked).toBe(1));
});

test('shows a short where its request was waited for', async ({ page, rpc, expect }) => {
  const scrollTo = scrollableFeed();
  const library = shortsLibrary(singleShorts(1, 2, { projectId: PROJECT }));
  const writing = requestFixture({ id: 'request-3', projectId: PROJECT, status: 'writing' });

  rpc.given({ ...media, 'shorts.requests': [writing], 'workflows.agentProgress': [] });
  rpc.handle(library.handlers);
  await page.open('/shorts?project=1');
  await screen.findByRole('article', { name: writing.topic });
  scrollTo(writing.topic);
  expect(reachable()).toEqual([screen.getByRole('article', { name: writing.topic })]);

  library.add(...singleShorts(3, 4, { projectId: PROJECT, requestId: writing.id }).toReversed());
  await rpc.update({ 'shorts.requests': [] });

  const arrived = await screen.findByRole('article', { name: 'Tides 4' });

  await waitFor(() => expect(reachable()).toEqual([arrived]));
});

test('remembers once that a short was watched, when its video plays', async ({
  page,
  rpc,
  expect
}) => {
  const scrollTo = scrollableFeed();
  const watched: bigint[] = [];

  playingVideos();
  rpc.given(media);
  rpc.handle({
    ...shortsLibrary(singleShorts(1, 3)).handlers,
    'shorts.watched': ({ id }) => {
      watched.push(id);
    }
  });
  await page.open('/shorts?project=1');
  const video = async (title: string) => {
    const slide = await screen.findByRole('article', { name: title });

    await waitFor(() => expect(slide.querySelector('video[src]')).not.toBeNull());

    return slide.querySelector('video')!;
  };

  fireEvent.play(await video('Tides 1'));
  await waitFor(() => expect(watched).toEqual([1n]));
  fireEvent.play(await video('Tides 1'));

  scrollTo('Tides 2');
  fireEvent.play(await video('Tides 2'));
  await waitFor(() => expect(watched).toEqual([1n, 2n]));
});

test('asks for more shorts of a subject near its end, and says when there is nothing to read', async ({
  page,
  rpc,
  expect
}) => {
  const asked: unknown[] = [];

  rpc.given({ ...media, ...connected });
  rpc.handle({
    ...shortsLibrary(singleShorts(1, 2)).handlers,
    'shorts.more': (input) => {
      asked.push(input);

      return { outcome: 'nothing_to_read' };
    }
  });
  await page.open('/shorts?project=1');

  expect(
    await screen.findByRole('article', { name: copy.ShortsNothingToReadTitle })
  ).toBeInTheDocument();
  expect(asked).toEqual([{ projectId: PROJECT, topic: copy.ShortsMoreTopic }]);
});

test.for(['english', 'italian'] as const)(
  'ends a subject in %s with the way to connect an AI provider, without asking for shorts',
  async (locale, { page, rpc, expect }) => {
    const words = catalogs[locale];
    const scrollTo = scrollableFeed();
    const writing = requestFixture({ id: 'request-3', projectId: PROJECT, status: 'writing' });
    let asked = 0;

    rpc.given({ ...media, ...aiSettings, 'workflows.agentProgress': [] });
    rpc.handle({
      ...shortsLibrary(singleShorts(1, 2)).handlers,
      'shorts.more': () => {
        asked++;

        return { outcome: 'started' };
      }
    });
    await page.open('/shorts?project=1', { locale });
    const end = await screen.findByRole('article', { name: words.ShortsPausedTitle });

    scrollTo(words.ShortsPausedTitle);
    expect(within(end).getByText(words.AiReadinessSetup)).toBeVisible();
    expect(asked).toBe(0);
    await page.user.click(
      within(end).getByRole('button', { name: new RegExp(words.AiReadinessOpenSettings, 'u') })
    );
    expect(await screen.findByRole('dialog', { name: words.Settings })).toBeVisible();
    await page.user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await rpc.update(connected);
    await waitFor(() => expect(asked).toBe(1));
    expect(reachable()).toEqual([end]);
    await rpc.update({ 'shorts.requests': [writing] });
    await waitFor(() => expect(end).not.toBeInTheDocument());
    expect(reachable()).toEqual([screen.getByRole('article', { name: writing.topic })]);
  }
);

test('a refused request for more shorts names the cause and leads to the settings', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ ...media, ...connected });
  rpc.handle({
    ...shortsLibrary(singleShorts(1, 2)).handlers,
    'shorts.more': () => {
      throw new StudyError('auth', 'Connect an account');
    }
  });
  await page.open('/shorts?project=1');
  const end = within(await screen.findByRole('article', { name: copy.ShortsMoreError }));

  expect(end.getByText(copy.AiFailureAuth)).toBeInTheDocument();
  expect(
    end.getByRole('button', { name: copy.AiReadinessOpenSettings, hidden: true })
  ).toBeInTheDocument();
  expect(end.getByRole('button', { name: copy.Retry, hidden: true })).toBeInTheDocument();
});

test('more shorts that could not be requested are not blamed on the AI provider', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ ...media, ...connected });
  rpc.handle({
    ...shortsLibrary(singleShorts(1, 2)).handlers,
    'shorts.more': () => {
      throw new StudyError('transient', 'The server never answered');
    }
  });
  await page.open('/shorts?project=1');
  const end = within(await screen.findByRole('article', { name: copy.ShortsMoreError }));

  expect(end.getByRole('button', { name: copy.Retry, hidden: true })).toBeInTheDocument();
  expect(end.queryByText(copy.AiFailureTransient)).toBeNull();
});

test('asks for nothing while a subject has no shorts, or while no subject is chosen', async ({
  page,
  rpc,
  expect
}) => {
  const library = shortsLibrary([]);

  rpc.given(media);
  rpc.handle({
    ...library.handlers,
    'shorts.more': () => {
      throw new StudyError('invalid_input', 'Never asked for here');
    }
  });
  await page.open('/shorts?project=1');
  expect(await screen.findByText(new RegExp(copy.ShortsEndless, 'u'))).toBeVisible();

  library.set(singleShorts(1, 2));
  await page.open('/shorts');
  await screen.findByRole('article', { name: 'Tides 2' });
  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  expect(rpc.queryClient.isMutating()).toBe(0);
  expect(screen.queryByRole('article', { name: copy.ShortsMoreError })).toBeNull();
});

test('goes from the address inside practice to the page of its own', async ({ page, expect }) => {
  const { router } = await page.open('/practice/shorts?project=1');

  await screen.findByText(copy.ShortsEmptyTitle);
  expect(router.state.location.href).toBe('/shorts?project=1');
});

test('makes the first shorts of a subject from its empty page', async ({ page, rpc, expect }) => {
  const asked: unknown[] = [];

  rpc.given({ 'auth.status': { signedIn: true, email: null, sharing: true } });
  rpc.handle({
    'shorts.create': (input) => {
      asked.push(input);

      return { requestId: request.id };
    }
  });
  await page.open('/shorts?project=1');
  await screen.findByText(copy.ShortsEmptyTitle);
  await page.user.click(screen.getAllByRole('button', { name: copy.ShortsCreate }).at(-1)!);
  const dialog = within(await screen.findByRole('dialog', { name: copy.ShortsCreate }));

  await page.user.type(dialog.getByRole('textbox', { name: copy.ShortsTopic }), 'The Moon');
  const start = dialog.getByRole('button', { name: copy.PracticeGenerateStart });

  await waitFor(() => expect(start).toBeEnabled());
  await page.user.click(start);

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(asked).toEqual([
    { projectId: PROJECT, topic: 'The Moon', inputs: [], style: 'storybook', sequence: undefined }
  ]);
});
