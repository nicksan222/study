import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vite-plus/test';

import { ShortQuestionCard } from './short-question.tsx';
import { ShortsFeed } from './shorts-feed.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('settles on the last slide a fast scroll reached', () => {
  const onActiveChange = vi.fn();
  let report: (entries: { target: Element; isIntersecting: boolean }[]) => void = () => {};

  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof report) {
        report = callback;
      }

      observe() {}

      disconnect() {}
    }
  );
  render(
    <ShortsFeed
      label="Shorts"
      labels={{ previous: 'Previous', next: 'Next' }}
      active="a"
      onActiveChange={onActiveChange}
      slides={['a', 'b', 'c'].map((id) => ({ id, label: id, stage: id }))}
    />
  );
  const [passed, reached] = ['b', 'c'].map((name) => screen.getByRole('article', { name }));

  act(() =>
    report([
      { target: passed!, isIntersecting: true },
      { target: passed!, isIntersecting: false },
      { target: reached!, isIntersecting: true }
    ])
  );

  expect(onActiveChange.mock.lastCall).toEqual(['c']);
});

test('reaches the steps before the slides, and only the controls of the slide on screen', () => {
  render(
    <ShortsFeed
      label="Shorts"
      labels={{ previous: 'Previous', next: 'Next' }}
      active="b"
      onActiveChange={() => {}}
      slides={['a', 'b', 'c'].map((id) => ({
        id,
        label: id,
        stage: <button type="button">Play {id}</button>,
        details: <button type="button">Delete {id}</button>
      }))}
    />
  );

  const reachable = screen
    .getAllByRole('button')
    .filter((button) => button.closest('[inert]') === null)
    .map((button) => button.textContent || button.getAttribute('aria-label'));

  expect(reachable).toEqual(['Previous', 'Next', 'Play b', 'Delete b']);
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

test('an answered question keeps the focus and its first answer', async () => {
  const user = userEvent.setup();

  render(
    <ShortQuestionCard
      heading="Quick question"
      question="What pulls the sea?"
      options={['The wind', 'The Moon']}
      answer={1}
      labels={{ right: 'Right.', wrong: 'The answer is The Moon.' }}
    />
  );
  const wrong = screen.getByRole('button', { name: 'The wind' });

  await user.click(wrong);
  expect(screen.getByText('The answer is The Moon.')).toBeVisible();
  expect(wrong).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'The Moon' }));
  expect(screen.getByText('The answer is The Moon.')).toBeVisible();
});

test('stays on its slide when others come before it, and does not move for later ones', () => {
  const shownInstead = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
  const scrolled = () =>
    shownInstead.mock.contexts.map((slide) => (slide as Element).getAttribute('aria-label'));
  const feed = (ids: readonly string[], active: string) => (
    <ShortsFeed
      label="Shorts"
      labels={{ previous: 'Previous', next: 'Next' }}
      active={active}
      onActiveChange={() => {}}
      slides={ids.map((id) => ({ id, label: id, stage: id }))}
    />
  );
  const { rerender } = render(feed(['b', 'c'], 'c'));

  expect(scrolled()).toEqual(['c']);

  rerender(feed(['b', 'c', 'd'], 'c'));
  expect(scrolled()).toEqual(['c']);

  rerender(feed(['a', 'b', 'c', 'd'], 'c'));
  expect(scrolled()).toEqual(['c', 'c']);

  // Someone scrolled there, so the feed is on it already.
  rerender(feed(['a', 'b', 'c', 'd'], 'd'));
  expect(scrolled()).toEqual(['c', 'c']);
});
