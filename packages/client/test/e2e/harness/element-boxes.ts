import type { Locator } from 'playwright';

/**
 * The viewport box of every element the locator matches, read in one browser frame, so a layout
 * shift cannot fall between two reads. An element that is not rendered has no box, as with
 * `Locator.boundingBox`.
 */
export function elementBoxes(elements: Locator) {
  return elements.evaluateAll((matches) =>
    matches.map((element) => {
      if (element.getClientRects().length === 0) return null;

      const { x, y, width, height } = element.getBoundingClientRect();

      return { x, y, width, height };
    })
  );
}
