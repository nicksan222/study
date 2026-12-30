import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';

import { ShortPlayer } from './short-player.tsx';

const labels = {
  play: 'Play',
  pause: 'Pause',
  replay: 'Play again',
  position: 'Position',
  soundOn: 'Sound on',
  soundOff: 'Sound off'
};

/** Plays and pauses as a browser would; jsdom has no media of its own. */
function fakeMedia({ soundAllowed }: { soundAllowed: boolean }) {
  const playing = new WeakSet<HTMLMediaElement>();

  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    return !playing.has(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement
  ) {
    if (!soundAllowed && !this.muted) throw new DOMException('Tap first', 'NotAllowedError');

    playing.add(this);
    fireEvent.play(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    playing.delete(this);
    fireEvent.pause(this);
  });
}

const player = (change: Partial<Parameters<typeof ShortPlayer>[0]> = {}) => (
  <ShortPlayer
    src="blob:tides"
    poster={undefined}
    active
    paused={false}
    muted={false}
    voiced
    labels={labels}
    onMutedChange={() => {}}
    {...change}
  />
);

const position = () => document.querySelector('video')!.currentTime;

beforeEach(() => fakeMedia({ soundAllowed: true }));
afterEach(() => vi.restoreAllMocks());

test('starts silent, and says so, where the browser refuses sound', async () => {
  const onMutedChange = vi.fn();

  fakeMedia({ soundAllowed: false });
  render(player({ onMutedChange }));

  expect(await screen.findByRole('button', { name: 'Pause' })).toBeVisible();
  expect(onMutedChange).toHaveBeenCalledWith(true);
});

test('lays the still picture behind a frame that is shorter than the screen, unannounced', () => {
  const { container } = render(player({ poster: 'blob:still' }));

  expect(container.querySelector('.ui-short-backdrop')).toHaveAttribute('src', 'blob:still');
  expect(screen.queryByRole('img')).toBeNull();
});

test('waits to be started by someone who asked for less motion', () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  render(player());

  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('pauses behind a dialog and goes on from the same place', async () => {
  const { rerender } = render(player());

  await screen.findByRole('button', { name: 'Pause' });
  document.querySelector('video')!.currentTime = 7;
  rerender(player({ paused: true }));
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
  expect(position()).toBe(7);

  rerender(player());
  expect(await screen.findByRole('button', { name: 'Pause' })).toBeVisible();
  expect(position()).toBe(7);
});

test('stays paused after a dialog when it was paused before', async () => {
  const { rerender } = render(player());

  fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
  rerender(player({ paused: true }));
  rerender(player());

  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('goes back to the start when its slide leaves', async () => {
  const { rerender } = render(player());

  await screen.findByRole('button', { name: 'Pause' });
  document.querySelector('video')!.currentTime = 7;
  rerender(player({ active: false }));

  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
  expect(position()).toBe(0);
});

test('keeps the cover of a slide that leaves without having played', () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  const { rerender } = render(player());
  const seek = vi.spyOn(document.querySelector('video')!, 'currentTime', 'set');

  rerender(player({ active: false }));

  expect(seek).not.toHaveBeenCalled();
});

test('leaves a new drawing paused for someone who had paused the earlier one', async () => {
  const { rerender } = render(player());

  fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
  rerender(player({ src: undefined }));
  rerender(player({ src: 'blob:redrawn' }));
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();

  // Coming back to the slide plays it, like any other.
  rerender(player({ src: 'blob:redrawn', active: false }));
  rerender(player({ src: 'blob:redrawn' }));
  expect(await screen.findByRole('button', { name: 'Pause' })).toBeVisible();
});

const hideTab = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  fireEvent(document, new Event('visibilitychange'));
};

test('pauses while its tab is hidden and goes on afterwards', async () => {
  render(player());
  await screen.findByRole('button', { name: 'Pause' });

  hideTab(true);
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();

  hideTab(false);
  expect(await screen.findByRole('button', { name: 'Pause' })).toBeVisible();
});

test('can be started again when another video replaces a playing one', async () => {
  render(player());
  await screen.findByRole('button', { name: 'Pause' });

  // Loading a source stops the video without a pause event.
  fireEvent.emptied(document.querySelector('video')!);
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('counts as seen once it plays', async () => {
  const onSeen = vi.fn();
  const { rerender } = render(player({ active: false, onSeen }));

  expect(onSeen).not.toHaveBeenCalled();

  rerender(player({ onSeen }));
  await screen.findByRole('button', { name: 'Pause' });
  expect(onSeen).toHaveBeenCalled();
});

test('counts as seen on screen when it may not start by itself', async () => {
  const onSeen = vi.fn();

  vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(
    new DOMException('Tap first', 'NotAllowedError')
  );
  render(player({ onSeen }));

  await vi.waitFor(() => expect(onSeen).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('counts as seen on screen for someone who asked for less motion', () => {
  const onSeen = vi.fn();

  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  render(player({ onSeen }));

  expect(onSeen).toHaveBeenCalledOnce();
});
