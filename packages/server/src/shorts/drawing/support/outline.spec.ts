import { describe, expect, it } from 'vite-plus/test';

import { at, bow, outlineFrom, rectangle } from './outline.ts';

describe('outlines', () => {
  it('goes from point to point and back to the start', () => {
    expect(outlineFrom(at(0, 0)).line(at(10, 0)).line(at(10, 5)).closed()).toBe('M0 0L10 0L10 5Z');
  });

  it('draws the other half the other way round', () => {
    const half = outlineFrom(at(-10, 0))
      .curve({ towards: at(-12, -8), to: at(-6, -9) })
      .bend({ leaving: at(-5, -10), arriving: at(-3, -11), to: at(-2, -12) });

    expect(half.mirrored().closed()).toBe(
      'M-10 0Q-12 -8 -6 -9C-5 -10 -3 -11 -2 -12L2 -12C3 -11 5 -10 6 -9Q12 -8 10 0Z'
    );
  });

  it('crosses once when the half ends on the middle line', () => {
    expect(outlineFrom(at(-4, 0)).line(at(0, -8)).mirrored().closed()).toBe('M-4 0L0 -8L4 0Z');
  });

  it('leaves an outline as it was when another is drawn on from it', () => {
    const start = outlineFrom(at(0, 0)).line(at(4, 0));

    start.line(at(9, 9));

    expect(start.open()).toBe('M0 0L4 0');
  });

  it('goes round an oval either way there is', () => {
    const start = outlineFrom(at(0, -5));

    expect(start.arc({ across: 5, to: at(5, 0) }).open()).toBe('M0 -5A5 5 0 0 1 5 0');
    expect(start.arc({ across: 5, long: true, to: at(5, 0) }).open()).toBe('M0 -5A5 5 0 1 1 5 0');
  });

  it('hangs a line between its ends', () => {
    expect(bow(at(0, 10), 20, 6)).toBe('M-10 10Q0 16 10 10');
  });

  it('keeps rounded corners within the box', () => {
    const box = { x: 5, y: 5, width: 10, height: 10 };

    expect(rectangle(box, 50)).toBe(rectangle(box, 5));
  });
});
