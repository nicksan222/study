import type { ShortRequest } from '../entities/short.entity.ts';
import { sequences } from '../scenes/support/sequences.ts';
import { numbersOf } from './short-picture.ts';
import type { ShortPicture } from './short-picture.ts';
import { requestedSequence } from './short-topics.ts';
import type { RejectedScript, ShortTopic } from './short-writing.ts';

/** What every writer of a request reads first, before the material and its own task. */
export function requestTask({ topic }: Pick<ShortRequest, 'topic'>): string {
  return JSON.stringify({ request: topic });
}

/** Pictures by number; `shown` tells a writer which ones it knows only by their description. */
function described(
  numbers: readonly number[],
  pictures: readonly ShortPicture[],
  shown: readonly number[]
) {
  return numbers.map((number) => ({
    number,
    description: pictures[number - 1]?.description,
    ...(shown.includes(number) ? {} : { shown: false })
  }));
}

/** What the planner is asked. */
export function planTask(
  request: Pick<ShortRequest, 'sequence'>,
  pictures: readonly ShortPicture[],
  shown: readonly number[]
): string {
  return JSON.stringify({
    sequence: requestedSequence(request, pictures),
    sequences: Object.entries(sequences)
      .filter(([, sequence]) => pictures.length || !sequence.needsPictures)
      .map(([name, { use }]) => ({ name, use })),
    pictures: described(numbersOf(pictures), pictures, shown)
  });
}

/** What a writer is asked for one short, with its earlier version when that has to be corrected. */
export function scriptTask(
  { title, focus, sequence, pictures: numbers }: ShortTopic,
  pictures: readonly ShortPicture[],
  shown: readonly number[],
  earlierVersion?: RejectedScript
): string {
  const { use, steps } = sequences[sequence];

  return JSON.stringify({
    short: { title, focus },
    sequence: { name: sequence, use, steps },
    pictures: described(numbers, pictures, shown),
    ...(earlierVersion ? { earlierVersion } : {})
  });
}
