import type {
  ContentInput,
  PageTransformContext,
  StudyNotesRequest,
  WorkflowEvent
} from '@study/contracts';

export type NoteStudyEvidence = Extract<ContentInput, { kind: 'note' }>;

export type TransformSuggestionRequested = Extract<
  WorkflowEvent,
  { type: 'TransformSuggestionRequested' }
>;

export type DocumentInput = Exclude<StudyNotesRequest['inputs'][number], { kind: 'note' }>;

export type ContextInput = PageTransformContext['inputs'][number];

export type ContextMessage = PageTransformContext['messages'][number];
