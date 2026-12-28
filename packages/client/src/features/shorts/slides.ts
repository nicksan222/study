import type { Short, ShortQuestion, ShortRequest } from '@study/server/api';

const SHORTS_BETWEEN_QUESTIONS = 3;

export type ShortsFeedSlide =
  | Readonly<{ kind: 'request'; id: string; request: ShortRequest }>
  | Readonly<{ kind: 'short'; id: string; short: Short }>
  | Readonly<{ kind: 'question'; id: string; short: Short; question: ShortQuestion }>;

/** Work in progress comes first; every few shorts, a question asks about one just watched. */
export function feedSlides(
  requests: readonly ShortRequest[],
  shorts: readonly Short[]
): ShortsFeedSlide[] {
  const slides: ShortsFeedSlide[] = requests.map((request) => ({
    kind: 'request',
    id: `request-${request.id}`,
    request
  }));
  let watched: Short[] = [];

  for (const short of shorts) {
    slides.push({ kind: 'short', id: `short-${short.id}`, short });

    if (short.status === 'ready') watched.push(short);

    if (watched.length < SHORTS_BETWEEN_QUESTIONS) continue;

    slides.push(...questionAbout(watched));
    watched = [];
  }

  return slides;
}

/** The oldest of them has had the longest to be forgotten. */
function questionAbout(watched: readonly Short[]): ShortsFeedSlide[] {
  for (const short of watched) {
    if (short.question === null) continue;

    return [{ kind: 'question', id: `question-${short.id}`, short, question: short.question }];
  }

  return [];
}
