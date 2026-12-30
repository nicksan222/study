import { FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import type { Style } from './style.ts';

/** Draws what is behind a scene. Scenes that follow each other get different ones. */
export function drawBackdrop(canvas: Canvas2D, style: Style, index: number, time: number): void {
  const ground = style.grounds[index % style.grounds.length]!;
  const sky = canvas.createLinearGradient(0, 0, 0, FRAME.height);

  sky.addColorStop(0, ground.sky[0]);
  sky.addColorStop(1, ground.sky[1]);
  canvas.fillStyle = sky;
  canvas.fillRect(0, 0, FRAME.width, FRAME.height);
  style.technique.backdrop(canvas, ground, index, time);
}
