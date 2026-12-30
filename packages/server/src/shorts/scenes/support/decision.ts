import { z } from 'zod';

import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { at } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene } from './define-scene.ts';
import { between, BOTTOM, LEFT, TOP } from './room.ts';
import { heading, sameSize } from './same-size.ts';

/** How far down the question reaches. */
const QUESTION_END = 300;

/** How far the cards stand in from the left, to leave room for the branches that lead to them. */
const BRANCH_ROOM = 68;

/** A question at the top, from which a trunk branches off to a card for each answer. */
export const decision = defineScene({
  use: 'to show how a condition decides what follows: if this, then that.',
  fields: {
    question: shown(52, 'What to ask.'),
    options: z
      .array(
        z.object({ answer: shown(18, 'An answer.'), result: shown(42, 'What follows from it.') })
      )
      .min(2)
      .max(3)
      .describe('What can be answered.')
  },
  draw(stage: Stage, { question, options }) {
    const asked = between(TOP, QUESTION_END);
    const cards = cardsFor(options.length);
    const size = sameSize(
      stage,
      options.map(({ result }) => result),
      wordsIn(cards[0]!.body),
      { size: 68 }
    );

    for (const [index, { answer, result }] of options.entries()) {
      const { box, header, body } = cards[index]!;
      // The second tint is left to the question.
      const fill = stage.tint(index === 0 ? 0 : index + 1);
      const trunkFrom = index === 0 ? asked.y : cards[index - 1]!.header.y;

      drawBranch(stage, header, {
        question: asked.y,
        trunkFrom,
        drawn: stage.progress(index, options.length, 0.4),
        seed: index
      });
      stage.reveal(index, options.length, box, () => {
        stage.surface(box);
        stage.surface(header, fill, true);
        stage.words(answer, inset(header, 24, 2), {
          ...heading(stage, 72),
          align: 'left',
          on: fill
        });
        stage.words(result, wordsIn(body), { size, align: 'left', on: stage.style.sheet });
      });
    }

    const fill = stage.tint(1);

    stage.surface(asked, fill, true);
    stage.display(question, inset(asked, 30, 18), { size: 104, align: 'center', on: fill });
  }
});

const wordsIn = (body: Box) => inset(body, 20, 8);

/** A card for each option, divided into a header for the answer and a body for its result. */
function cardsFor(count: number): { box: Box; header: Box; body: Box }[] {
  const room = {
    ...between(QUESTION_END + 28, BOTTOM, AREA.width - BRANCH_ROOM),
    // Keeps the right edges of the cards at the edge of the area.
    x: AREA.x + BRANCH_ROOM / 2
  };

  return rows(room, count, { gap: 26, tallest: 320 }).map((box) => {
    const [header, body] = split(box, count > 2 ? 0.39 : 0.36);

    return { box, header, body };
  });
}

/**
 * The line from the question to the header of a card. It starts at `trunkFrom`, where the branch
 * above it left the trunk, but its dot comes all the way from the question.
 */
function drawBranch(
  stage: Stage,
  header: Box,
  {
    question,
    trunkFrom,
    drawn,
    seed
  }: { question: number; trunkFrom: number; drawn: number; seed: number }
): void {
  const trunkX = LEFT + 24;
  const turn = at(trunkX, header.y);
  const end = at(header.x - header.width / 2, header.y);

  stage.line([at(trunkX, trunkFrom), turn, end], drawn, stage.ground.accent, 10);
  stage.travel([at(trunkX, question), turn, end], drawn, { radius: 12, seconds: 3.2, seed });
}
