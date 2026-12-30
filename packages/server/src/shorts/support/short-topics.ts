import type { SequenceName } from '../entities/short-sequence.entity.ts';
import type { ShortRequest } from '../entities/short.entity.ts';
import { needsPictures } from '../scenes/support/sequences.ts';
import { numbersOf } from './short-picture.ts';
import type { ShortPicture } from './short-picture.ts';
import { planLimits as limits } from './short-writing.ts';
import type { ShortTopic } from './short-writing.ts';

/** The short a request is worth when its plan says nothing: the request itself. */
const unplanned: ShortTopic = {
  title: '',
  focus: '',
  sequence: 'explain_concept',
  pictures: []
};

/** The sequence every short has to follow. A tour of no pictures leaves the choice to the plan. */
export function requestedSequence(
  { sequence }: Pick<ShortRequest, 'sequence'>,
  pictures: readonly ShortPicture[]
) {
  return needsPictures(sequence) && !pictures.length ? undefined : sequence;
}

/**
 * The planned shorts, held to the request, its pictures and the limits of a plan. A plan that
 * breaks them is mended, since asking again costs as much.
 */
export function acceptedTopics(
  planned: readonly ShortTopic[],
  request: Pick<ShortRequest, 'topic' | 'sequence'>,
  pictures: readonly ShortPicture[]
): ShortTopic[] {
  const requested = requestedSequence(request, pictures);
  const topics = (planned.length ? planned : [unplanned]).slice(0, limits.topics).map((topic) => ({
    title: (topic.title.trim() || request.topic).slice(0, limits.title),
    focus: (topic.focus.trim() || request.topic).slice(0, limits.focus),
    sequence: requested ?? topic.sequence,
    pictures: [...new Set(topic.pictures)]
      .filter((number) => pictures[number - 1])
      .slice(0, limits.pictures)
  }));

  return requested && needsPictures(requested)
    ? withEveryPicture(topics, requested, request.topic, pictures)
    : topics.map(withoutEmptyTour);
}

/** No script can show the pictures of a tour that has none. */
function withoutEmptyTour(topic: ShortTopic): ShortTopic {
  return needsPictures(topic.sequence) && !topic.pictures.length
    ? { ...topic, sequence: unplanned.sequence }
    : topic;
}

/**
 * Puts every picture of a tour in exactly one short. Pictures the plan forgot fill the shorts that
 * have room, then shorts of their own.
 */
function withEveryPicture(
  topics: readonly ShortTopic[],
  sequence: SequenceName,
  subject: string,
  pictures: readonly ShortPicture[]
): ShortTopic[] {
  const left = new Set(numbersOf(pictures));
  const take = (numbers: readonly number[], most: number) => {
    const taken = numbers.filter((number) => left.has(number)).slice(0, most);

    for (const number of taken) left.delete(number);

    return taken;
  };
  const planned = topics.map((topic) => ({
    ...topic,
    pictures: take(topic.pictures, limits.pictures)
  }));
  const tours = planned
    .map((topic) => ({
      ...topic,
      pictures: [...topic.pictures, ...take([...left], limits.pictures - topic.pictures.length)]
    }))
    .filter((topic) => topic.pictures.length);

  while (left.size && tours.length < limits.topics) {
    const numbers = take([...left], limits.pictures);
    const shown = numbers.map((number) => pictures[number - 1]?.description).filter(Boolean);

    tours.push({
      title: subject.slice(0, limits.title),
      focus: `Explain what these pictures show: ${shown.join('; ')}`.slice(0, limits.focus),
      sequence,
      pictures: numbers
    });
  }

  return tours;
}
