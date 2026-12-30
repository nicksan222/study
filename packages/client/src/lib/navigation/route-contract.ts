import type { StaticMessageKey } from '@study/localization';
import {
  materialVersionIdSchema,
  contentSnapshotIdSchema,
  noteIdSchema,
  pageVersionIdSchema,
  quizAttemptIdSchema,
  projectIdSchema
} from '@study/server/api';
import type { NoteId } from '@study/server/api';
import { notFound } from '@tanstack/react-router';

import type { SidebarRouteConfig } from './sidebar-config';

export type Section = 'notes' | 'practice' | 'shorts' | 'assistant' | 'uploads';

export type PageMetadata = {
  title: StaticMessageKey;
  section: Section;
  scope: 'global' | 'project';
  sidebar?: SidebarRouteConfig;
};

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    header?: 'workspace';
    title?: StaticMessageKey;
    section?: Section;
    scope?: 'global' | 'project';
    sidebar?: SidebarRouteConfig;
  }
}

export type AppSearch = {
  project?: string;
  attempt?: string;
  version?: string;
  pageVersion?: string;
  sourceRevision?: string;
  sourceSnapshot?: string;
  fromUploads?: string;
};

/** A positive decimal identity that fits the shared bigint ID range. */
export function decimalId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[1-9][0-9]{0,18}$/.test(value) &&
    projectIdSchema.safeParse(BigInt(value)).success
  );
}

/** A route identity as a branded ID; anything that is not a decimal ID is rejected. */
export function routeId<Id>(schema: { parse: (id: bigint) => Id }, value: string): Id {
  if (!decimalId(value)) throw new Error('Invalid route identity');

  return schema.parse(BigInt(value));
}

/** How a path names a note; one that names none is not a page. */
export const noteParams = {
  parse: ({ noteId }: { noteId: string }) => {
    if (!decimalId(noteId)) throw notFound();

    return { noteId: routeId(noteIdSchema, noteId) };
  },
  stringify: ({ noteId }: { noteId: NoteId }) => ({ noteId: String(noteId) })
};

function versionReference(value: unknown, valid: (id: bigint) => boolean) {
  if (value === undefined) return undefined;

  if (!decimalId(value) || !valid(BigInt(value))) throw new Error('Invalid version identity');

  return value;
}

export function validateSearch(search: Record<string, unknown>): AppSearch {
  const attempt = versionReference(
    search.attempt,
    (id: bigint) => quizAttemptIdSchema.safeParse(id).success
  );
  const version = versionReference(
    search.version,
    (id: bigint) => materialVersionIdSchema.safeParse(id).success
  );
  const pageVersion = versionReference(
    search.pageVersion,
    (id: bigint) => pageVersionIdSchema.safeParse(id).success
  );
  const sourceSnapshot = versionReference(
    search.sourceSnapshot,
    (id: bigint) => contentSnapshotIdSchema.safeParse(id).success
  );
  const sourceRevision = versionReference(search.sourceRevision, (revision) => revision > 0n);

  if ((sourceSnapshot === undefined) !== (sourceRevision === undefined))
    throw new Error('Incomplete source extraction identity');

  return {
    ...(search.fromUploads === '1' ? { fromUploads: '1' } : {}),
    ...(sourceSnapshot && sourceRevision ? { sourceSnapshot, sourceRevision } : {}),
    ...(pageVersion ? { pageVersion } : {}),
    ...(decimalId(search.project) ? { project: search.project } : {}),
    ...(version ? { version } : {}),
    ...(attempt ? { attempt } : {})
  };
}
