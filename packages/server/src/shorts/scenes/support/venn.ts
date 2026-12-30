import { apart } from '../../drawing/support/canvas.ts';
import { pulse } from '../../drawing/support/motion.ts';
import { at, outlineFrom, oval } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene } from './define-scene.ts';
import { heading, sameSize } from './same-size.ts';

/** How far each oval reaches from its middle. */
const ACROSS = 308;

const DOWN = 320;

/** How far the middle of each oval is above or below the middle of the area. */
const OFF_CENTRE = 155;

/** Two ovals, one above the other, with what they share where they overlap. */
export const venn = defineScene({
  use: 'to show what two things share and what only one of them has.',
  fields: {
    left: shown(18, 'One thing.'),
    right: shown(18, 'The other.'),
    only_left: shown(32, 'What only the first has.'),
    both: shown(32, 'What they share.'),
    only_right: shown(32, 'What only the second has.')
  },
  draw(stage: Stage, { left, right, only_left, both, only_right }) {
    // The first oval is above the middle of the area (-1), the second below it (1).
    const sides = [
      { name: left, only: only_left, direction: -1, fill: stage.tint(0) },
      { name: right, only: only_right, direction: 1, fill: stage.tint(1) }
    ];
    // The narrowest and the lowest of the rooms below, so that the size fits all three.
    const size = sameSize(
      stage,
      [only_left, both, only_right],
      { width: 400, height: 152 },
      { size: 90 }
    );
    // The two lean towards each other and back, and what they share grows with it.
    const closer = 8 * stage.awake * pulse(stage.moment.time, { every: 3.6 });

    for (const { direction, fill } of sides)
      apart(stage.canvas, () => {
        stage.canvas.translate(0, -direction * closer);
        stage.shape(oval(AREA.x, AREA.y + direction * OFF_CENTRE, ACROSS, DOWN), {
          fill,
          solid: true
        });
      });

    for (const [index, { name, only, direction, fill }] of sides.entries()) {
      const nameRoom = { x: AREA.x, y: AREA.y + direction * 380, width: 350, height: 88 };
      const onlyRoom = { x: AREA.x, y: AREA.y + direction * 253, width: 480, height: 152 };

      stage.words(name, nameRoom, { ...heading(stage, 88), align: 'center', on: fill });
      stage.reveal(index, 3, onlyRoom, () =>
        stage.words(only, onlyRoom, { size, align: 'center', on: fill })
      );
    }

    const sharedRoom = { ...AREA, width: 400, height: 176 };

    stage.reveal(2, 3, sharedRoom, () => {
      drawOverlap(stage, closer);
      stage.words(both, sharedRoom, { size, align: 'center', on: stage.style.sheet });
    });
  }
});

/** Covers what both ovals cover, while each has moved `closer` to the other. */
function drawOverlap(stage: Stage, closer: number): void {
  const halfHeight = DOWN - OFF_CENTRE;
  // The outlines cross at the height of the middle, where the overlap is widest.
  const halfWidth = ACROSS * Math.sqrt(1 - (OFF_CENTRE / DOWN) ** 2);
  const [leftTip, rightTip] = [at(AREA.x - halfWidth, AREA.y), at(AREA.x + halfWidth, AREA.y)];
  const outline = outlineFrom(leftTip)
    .arc({ across: ACROSS, down: DOWN, to: rightTip })
    .arc({ across: ACROSS, down: DOWN, to: leftTip })
    .closed();

  apart(stage.canvas, () => {
    stage.canvas.translate(0, AREA.y);
    stage.canvas.scale(1, 1 + closer / halfHeight);
    stage.canvas.translate(0, -AREA.y);
    stage.shape(outline, { fill: stage.style.sheet, solid: true });
  });
}
