import { z } from 'zod';

import { sourceIdSchema } from '#api/ids';
import { parseStored } from '#core/workflows';

import { shortRequestSchema, shortSchema } from '../entities/short.entity.ts';
import type { Short, ShortQuestion, ShortRequest } from '../entities/short.entity.ts';
import type { Page } from '../scenes/support/pages.ts';
import { sceneQuestion } from '../scenes/support/scenes.ts';
import type { ShortDetailsRow, ShortRequestRow, ShortRow } from '../shorts.repository.types.ts';

/** Pages were checked when they were written, and splitting leaves lists shorter than a writer may. */
const storedPagesSchema = z.array(z.custom<Page>());

const storedPicturesSchema = z.array(sourceIdSchema);

export const storedPages = (pages: string): Page[] => parseStored(storedPagesSchema, pages);

export const storedPictures = (pictures: string) => parseStored(storedPicturesSchema, pictures);

export const storedInputs = (inputs: string) =>
  parseStored(shortRequestSchema.shape.inputs, inputs);

/** What the shorts of a request were asked to be, shared by the request and each of its shorts. */
function requested(row: ShortRequestRow) {
  return {
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    ...(row.sequence === null ? {} : { sequence: row.sequence }),
    topic: row.topic,
    inputs: storedInputs(row.inputs),
    createdAt: row.created_at
  };
}

export function requestView(row: ShortRequestRow): ShortRequest {
  return shortRequestSchema.parse({
    ...requested(row),
    id: row.id,
    style: row.style,
    status: row.error_kind ? 'failed' : 'writing',
    errorKind: row.error_kind
  });
}

export function shortView({ short, request, ...video }: ShortDetailsRow): Short {
  const pages = storedPages(short.pages);

  return shortSchema.parse({
    ...requested(request),
    id: short.id,
    requestId: short.request_id,
    title: short.title,
    style: short.style,
    language: short.language,
    part: Number(short.part),
    parts: Number(short.parts),
    leftOut: Number(short.left_out),
    status: statusOf(short, video.eventId),
    errorKind: short.error_kind,
    transcript: pages.flatMap(({ lines }) => lines).join(' '),
    question: questionIn(pages),
    durationMs: video.durationMs === null ? null : Number(video.durationMs),
    bytes: video.bytes === null ? null : Number(video.bytes),
    voiced: video.voiced ?? false,
    watched: short.watched_at !== null,
    createdAt: short.created_at
  });
}

/** A short is ready once it has the video it asked for last; until then it may show an older one. */
function statusOf(short: ShortRow, drawnFor: string | null): Short['status'] {
  if (drawnFor === short.event_id) return 'ready';

  return short.error_kind === null ? 'rendering' : 'failed';
}

function questionIn(pages: readonly Page[]): ShortQuestion | null {
  for (const { scene } of pages) {
    const question = sceneQuestion(scene);

    if (question) return question;
  }

  return null;
}
