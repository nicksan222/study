import { split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { sameSize } from './same-size.ts';

/** One entry of a chart, written on a line: its name on the left, its number on the right. */
interface Entry {
  readonly name: string;
  readonly number: string;
}

interface EntrySizes {
  readonly nameSize: number;
  readonly numberSize: number;
}

const nameAndNumber = (line: Box) => split(line, 0.7, { gap: 20, side: 'across' });

/** The sizes at which every name and every number fits on a line like the one given. */
export function entrySizes(stage: Stage, line: Box, entries: readonly Entry[]): EntrySizes {
  const [nameRoom, numberRoom] = nameAndNumber(line);
  const names = entries.map(({ name }) => name);
  const numbers = entries.map(({ number }) => number);
  const { family } = stage.style.display;

  return {
    nameSize: sameSize(stage, names, nameRoom, { size: 96 }),
    numberSize: sameSize(stage, numbers, numberRoom, { size: 92, family })
  };
}

export function writeEntry(
  stage: Stage,
  line: Box,
  { name, number }: Entry,
  { nameSize, numberSize }: EntrySizes
): void {
  const [nameRoom, numberRoom] = nameAndNumber(line);
  const { family } = stage.style.display;

  stage.words(name, nameRoom, { size: nameSize, align: 'left' });
  stage.words(number, numberRoom, { size: numberSize, align: 'right', family });
}
