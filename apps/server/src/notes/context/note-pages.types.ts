import type { PageTransformContext, StudyNotesRequest } from '@study/server/api';

import type { WorkflowEvent } from '../../api/events.ts';
import type { ContentInput } from '../../api/inputs.ts';

export type NoteStudyEvidence = Extract<ContentInput, { kind: 'note' }>;

export type TransformSuggestionRequested = Extract<
  WorkflowEvent,
  { type: 'TransformSuggestionRequested' }
>;

export type DocumentInput = Exclude<StudyNotesRequest['inputs'][number], { kind: 'note' }>;

export type ContextInput = PageTransformContext['inputs'][number];

export type ContextMessage = PageTransformContext['messages'][number];
