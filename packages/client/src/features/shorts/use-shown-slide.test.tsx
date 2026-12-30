import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';

import { requestFixture, shortFixture, singleShorts } from '#client/test/shorts-library.ts';

import { requestSlides, shortSlides } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';
import { useSettledPosition, useShownSlide } from './use-shown-slide.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const show = (slides: readonly ShortsFeedSlide[], opensOn?: string) =>
  renderHook(
    (current: readonly ShortsFeedSlide[]) => {
      const { position, show: showSlide } = useShownSlide(current, opensOn);

      return { shown: current[position]?.id, show: showSlide };
    },
    { initialProps: slides }
  );

test('follows its slide while others come before and after it', () => {
  const hook = show(shortSlides(singleShorts(4, 6)), 'short-5');

  expect(hook.result.current.shown).toBe('short-5');

  hook.rerender(shortSlides(singleShorts(1, 9)));
  expect(hook.result.current.shown).toBe('short-5');
});

test('shows what took the place of a slide that went', () => {
  const shorts = singleShorts(1, 2);
  const hook = show(shortSlides(shorts), 'short-1');

  hook.rerender(shortSlides(shorts.slice(1)));
  expect(hook.result.current.shown).toBe('short-2');

  hook.rerender([]);
  expect(hook.result.current.shown).toBeUndefined();
});

test('goes from a request to the first short it became, wherever it stands', () => {
  const [before] = singleShorts(1, 1);
  const requests = ['older', 'awaited'].map((id) => requestFixture({ id }));
  const hook = show([...shortSlides([before!]), ...requestSlides(requests, [])], 'request-awaited');
  const arrived = [3, 2].map((id) => shortFixture(id, { requestId: 'awaited' }));

  hook.rerender([...shortSlides([before!, ...arrived]), ...requestSlides(requests, arrived)]);
  expect(hook.result.current.shown).toBe('short-3');
});

test('settles only where scrolling rests', () => {
  const slides = shortSlides(singleShorts(4, 9));
  const { result, rerender } = renderHook(
    (position: number) => useSettledPosition(slides, position),
    {
      initialProps: 0
    }
  );

  rerender(1);
  act(() => void vi.advanceTimersByTime(200));
  rerender(2);
  act(() => void vi.advanceTimersByTime(200));
  expect(result.current).toBe(0);

  act(() => void vi.advanceTimersByTime(50));
  expect(result.current).toBe(2);
});
