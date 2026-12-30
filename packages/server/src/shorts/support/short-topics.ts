import type { ShortRequest } from '../entities/short.entity.ts';
import { numbersOf } from './short-picture.ts';
import type { ShortPicture } from './short-picture.ts';
import type { ShortTopic } from './short-writing.ts';

/** What a plan may ask for. A plan over these limits is cut, since asking again costs as much. */
const limits = { topics: 6, title: 200, focus: 1500, pictures: 12 };

/** Leaves room in a script for its opening and ending, with a scene for each picture. */
const TOUR_PICTURES = 8;

/** The planned shorts, held to the request, its pictures and the limits of a plan. */
export function acceptedTopics(
  planned: readonly ShortTopic[],
  request: Pick<ShortRequest, 'topic' | 'sequence'>,
  pictures: readonly ShortPicture[]
): ShortTopic[] {
  const topics = planned.slice(0, limits.topics).map((topic) => ({
    title: topic.title.trim().slice(0, limits.title),
    focus: topic.focus.trim().slice(0, limits.focus),
    sequence: request.sequence ?? topic.sequence,
    pictures: [...new Set(topic.pictures)]
      .filter((number) => pictures[number - 1])
      .slice(0, limits.pictures)
  }));

  return request.sequence === 'picture_tour' && pictures.length
    ? withEveryPicture(topics, request.topic, pictures)
    : topics;
}

/**
 * Puts every picture of a tour in exactly one short. Pictures the plan forgot fill the shorts that
 * have room, then shorts of their own.
 */
function withEveryPicture(
  topics: readonly ShortTopic[],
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
    pictures: take(topic.pictures, TOUR_PICTURES)
  }));
  const tours = planned
    .map((topic) => ({
      ...topic,
      pictures: [...topic.pictures, ...take([...left], TOUR_PICTURES - topic.pictures.length)]
    }))
    .filter((topic) => topic.pictures.length);

  while (left.size && tours.length < limits.topics) {
    const numbers = take([...left], TOUR_PICTURES);
    const shown = numbers.map((number) => pictures[number - 1]?.description).filter(Boolean);

    tours.push({
      title: subject.slice(0, limits.title),
      focus: `Explain what these pictures show: ${shown.join('; ')}`.slice(0, limits.focus),
      sequence: 'picture_tour',
      pictures: numbers
    });
  }

  return tours;
}
