/** @file Prepares standalone study notes using retained notebook and material evidence. */
import { authoredPageInputLimit, StudyError } from '@study/contracts';
import type {
  pageTransformContextSchema,
  ProjectId,
  studyNotesRequestSchema,
  transformKeySchema,
  transformPublicationSchema,
  transformSnapshotSchema
} from '@study/contracts';
import { publicationTransaction, transaction } from '@study/server';
import type { Transaction } from '@study/server';

import {
  versionInTransaction,
  pageInTransaction,
  wholeDocumentExcerpts,
  requestStudyNotesInTransaction,
  transformInTransaction,
  publishTransformInTransaction
} from '#server/features/pages/index';
import {
  belongsToProjectInTransaction,
  extractionInTransaction
} from '#server/features/sources/index';

import { studyContext } from './study-evidence.ts';

type StudyNotes = typeof studyNotesRequestSchema.Type;

type Context = typeof pageTransformContextSchema.Type;

type DocumentInput = Exclude<StudyNotes['inputs'][number], { kind: 'note' }>;

function exactDocument(
  tx: Transaction,
  input: DocumentInput,
  projectId: ProjectId,
  admitting: boolean
) {
  if (input.kind === 'source') {
    if (!belongsToProjectInTransaction(tx, input.sourceId, projectId))
      throw new StudyError('invalid_input', 'Material is outside the requested subject');

    return { ...extractionInTransaction(tx, input), pageId: null };
  }

  const version = versionInTransaction(tx, input.versionId);
  const page = pageInTransaction(tx, { id: version.pageId });

  if (
    version.status !== 'published' ||
    (admitting && (!page.projectIds.includes(projectId) || page.archivedAt !== null))
  )
    throw new StudyError('invalid_input', 'Select an active page in the requested subject');

  return { ...version, name: page.title };
}

function fullDocument(
  tx: Transaction,
  input: DocumentInput,
  projectId: ProjectId,
  admitting: boolean
) {
  const exact = exactDocument(tx, input, projectId, admitting);
  const excerpts = wholeDocumentExcerpts(exact.document);

  if (!excerpts.length) throw new StudyError('invalid_input', 'Study evidence has no text');

  return {
    input,
    scope: { kind: 'document' as const },
    name: exact.name,
    pageId: exact.pageId,
    snapshotId: exact.snapshotId,
    document: exact.document,
    excerpts
  };
}

export function studyNotesContext(
  tx: Transaction,
  request: typeof transformSnapshotSchema.Type,
  admitting = false
): Context {
  const settings = request.studyNotes;

  if (!settings) throw new StudyError('invalid_input', 'Study notes request expected');

  const inputs: Context['inputs'][number][] = [];
  const messagesByVersion = new Map<
    Context['messages'][number]['versionId'],
    Context['messages'][number]
  >();

  for (const input of settings.inputs) {
    if (input.kind === 'note') {
      for (const message of studyContext(tx, input, settings.projectId).messages)
        messagesByVersion.set(message.versionId, message);
    } else inputs.push(fullDocument(tx, input, settings.projectId, admitting));
  }

  const messages = [...messagesByVersion.values()];

  if (inputs.length + messages.length > authoredPageInputLimit)
    throw new StudyError('not_enough', 'Select fewer sources for study notes');

  const size =
    messages.reduce((count, message) => count + message.text.length, 0) +
    inputs.reduce(
      (count, input) => count + input.excerpts.reduce((n, excerpt) => n + excerpt.text.length, 0),
      0
    );

  if (size === 0 || size > 200000)
    throw new StudyError('not_enough', 'Study evidence is empty or exceeds the generation limit');

  return {
    requestId: request.contextRequestId,
    noteId: null,
    intentKey: settings.key,
    instruction: request.instruction,
    preferences: { language: settings.language },
    selectionRevision: 0n,
    inputs,
    messages,
    excludedMessages: 0
  };
}

export const studyNotesOperations = {
  generateStudyNotes: (settings: StudyNotes) =>
    transaction((tx) => {
      const { created, request } = requestStudyNotesInTransaction(tx, settings);

      if (created) studyNotesContext(tx, request, true);

      return request;
    }),
  studyNotesContext: (input: typeof transformKeySchema.Type) =>
    transaction((tx) => studyNotesContext(tx, transformInTransaction(tx, input))),
  publishStudyNotes: (input: typeof transformPublicationSchema.Type) =>
    publicationTransaction((tx) => {
      const request = transformInTransaction(tx, input);
      const context = request.resultVersionId === null ? studyNotesContext(tx, request) : undefined;

      return publishTransformInTransaction(tx, context, input);
    })
};
