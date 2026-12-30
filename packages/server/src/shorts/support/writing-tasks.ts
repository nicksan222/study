import type { ShortRequest } from '../entities/short.entity.ts';
import { sequences } from '../scenes/support/sequences.ts';
import { numbersOf } from './short-picture.ts';
import type { ShortPicture } from './short-picture.ts';
import { requestedSequence } from './short-topics.ts';
import type { EarlierVersion, ShortTopic } from './short-writing.ts';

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

export function planTask(
  request: Pick<ShortRequest, 'sequence'>,
  pictures: readonly ShortPicture[],
  shown: readonly number[],
  alreadyMade: readonly string[] = []
): string {
  return JSON.stringify({
    ...(alreadyMade.length ? { alreadyMade } : {}),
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
  earlierVersion?: EarlierVersion
): string {
  const { use, steps } = sequences[sequence];

  return JSON.stringify({
    short: { title, focus },
    sequence: { name: sequence, use, steps },
    pictures: described(numbers, pictures, shown),
    ...(earlierVersion ? { earlierVersion } : {})
  });
}
