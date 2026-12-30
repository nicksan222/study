import { apart } from './canvas.ts';
import type { Canvas2D, Picture } from './canvas.ts';
import type { Box } from './layout.ts';
import type { Point } from './outline.ts';

/**
 * Fills a box with a picture, `zoom` times as large as that takes, and cuts off the rest. `focus` is
 * the place in the picture, in shares of its size, that comes as near the middle as its edges allow.
 */
export function drawPicture(
  canvas: Canvas2D,
  picture: Picture,
  box: Box,
  { focus, zoom }: { focus: Point; zoom: number }
): void {
  const [left, top] = [box.x - box.width / 2, box.y - box.height / 2];
  const scale = Math.max(box.width / picture.width, box.height / picture.height) * zoom;
  const width = picture.width * scale;
  const height = picture.height * scale;

  apart(canvas, () => {
    canvas.beginPath();
    canvas.rect(left, top, box.width, box.height);
    canvas.clip();
    canvas.drawImage(
      picture.image,
      left + offsetFor(box.width, width, focus.x),
      top + offsetFor(box.height, height, focus.y),
      width,
      height
    );
  });
}

/** How far a picture of `size` is moved back to bring `focus` to the middle, leaving no gap. */
const offsetFor = (room: number, size: number, focus: number) =>
  Math.min(0, Math.max(room - size, room / 2 - size * focus));
