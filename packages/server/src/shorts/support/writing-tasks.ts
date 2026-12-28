import type { ShortRequest } from '../entities/short.entity.ts';
import { sequences } from '../scenes/support/sequences.ts';
import type { ShortPicture } from '../shorts.service.types.ts';
import type { ShortTopic } from './short-writing.ts';

/** The part of a request its writers are told about. */
type Asked = Pick<ShortRequest, 'topic' | 'sequence'>;

function described(pictures: readonly ShortPicture[], numbers?: readonly number[]) {
  return pictures
    .map(({ description }, index) => ({ number: index + 1, description }))
    .filter(({ number }) => !numbers || numbers.includes(number));
}

/** What the planner is asked, before the material that follows it. */
export function planTask(request: Asked, pictures: readonly ShortPicture[]): string {
  return JSON.stringify({
    request: request.topic,
    ...(request.sequence ? { sequence: request.sequence } : {}),
    sequences: Object.entries(sequences).map(([name, { use }]) => ({ name, use })),
    pictures: described(pictures)
  });
}

/** What a writer is asked for one short, with what was wrong with an earlier version. */
export function scriptTask(
  request: Asked,
  { title, focus, sequence, pictures: numbers }: ShortTopic,
  pictures: readonly ShortPicture[],
  problems: string
): string {
  return JSON.stringify({
    request: request.topic,
    short: { title, focus },
    sequence: { name: sequence, ...sequences[sequence] },
    pictures: described(pictures, numbers),
    ...(problems ? { problemsWithEarlierVersion: problems } : {})
  });
}
