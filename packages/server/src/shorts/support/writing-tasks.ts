import { stringify } from '#core/workflows';

import type { ShortTopic } from '../dto/short-writing.dto.ts';
import type { ShortRequest } from '../entities/short.entity.ts';
import { sequences } from '../scenes/sequences.ts';
import type { ShortPicture } from '../shorts.service.types.ts';

function described(pictures: readonly ShortPicture[], numbers?: readonly number[]) {
  return pictures
    .map(({ description }, index) => ({ number: index + 1, description }))
    .filter(({ number }) => !numbers || numbers.includes(number));
}

/** What the planner is asked, before the material that follows it. */
export function planTask(request: ShortRequest, pictures: readonly ShortPicture[]): string {
  return stringify({
    request: request.topic,
    ...(request.sequence ? { sequence: request.sequence } : {}),
    sequences: Object.entries(sequences).map(([name, { use }]) => ({ name, use })),
    pictures: described(pictures)
  });
}

/** What a writer is asked for one short, with what was wrong with an earlier version. */
export function scriptTask(
  request: ShortRequest,
  { title, focus, sequence, pictures: numbers }: ShortTopic,
  pictures: readonly ShortPicture[],
  problems: string
): string {
  return stringify({
    request: request.topic,
    short: { title, focus },
    sequence: { name: sequence, ...sequences[sequence] },
    pictures: described(pictures, numbers),
    ...(problems ? { problemsWithEarlierVersion: problems } : {})
  });
}
