import type { Short, ShortQuestion, ShortRequest } from '@study/server/api';

/** Shorts are counted by their ids, which rise by one with each short made. */
const SHORTS_PER_QUESTION = 3n;

export type ShortsFeedSlide =
  | Readonly<{ kind: 'request'; id: string; request: ShortRequest }>
  | Readonly<{ kind: 'short'; id: string; short: Short }>
  | Readonly<{ kind: 'question'; id: string; short: Short; question: ShortQuestion }>
  /** Stands in for older shorts that could not be loaded. */
  | Readonly<{ kind: 'unloaded'; id: 'unloaded'; retry: () => void }>;

/**
 * Work in progress comes first; every few shorts, a question asks about one just watched.
 *
 * A question's place depends only on the ids around it, never on how many slides precede it, so
 * new shorts and older pages leave the slides already in the feed where they are.
 */
export function feedSlides(
  requests: readonly ShortRequest[],
  newestFirst: readonly Short[]
): ShortsFeedSlide[] {
  const slides: ShortsFeedSlide[] = requests.map((request) => ({
    kind: 'request',
    id: `request-${request.id}`,
    request
  }));
  const newest = newestFirst[0]?.id ?? 0n;
  let watched: Short[] = [];

  for (const [index, short] of newestFirst.entries()) {
    slides.push({ kind: 'short', id: `short-${short.id}`, short });
    watched.push(short);

    if (!endsGroup(short, newestFirst[index + 1])) continue;

    if (newest >= lastIdOfGroup(short)) slides.push(...questionAbout(watched));

    watched = [];
  }

  return slides;
}

const groupOf = (short: Short) => (short.id - 1n) / SHORTS_PER_QUESTION;

const lastIdOfGroup = (short: Short) => (groupOf(short) + 1n) * SHORTS_PER_QUESTION;

/** Whether no short of the same group can follow, even on a page that is still to load. */
function endsGroup(short: Short, older: Short | undefined) {
  if (older !== undefined) return groupOf(older) !== groupOf(short);

  return short.id % SHORTS_PER_QUESTION === 1n;
}

/** The first one watched has had the longest to be forgotten. Its video must exist to be watched. */
function questionAbout(watched: readonly Short[]): ShortsFeedSlide[] {
  const short = watched.find(({ question }) => question !== null);

  if (!short?.question || short.durationMs === null) return [];

  return [{ kind: 'question', id: `question-${short.id}`, short, question: short.question }];
}
