import type { ErrorKind, NoteId } from '@study/contracts';

export type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

export type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };
