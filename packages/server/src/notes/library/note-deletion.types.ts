import type { ErrorKind } from '#api/errors';
import type { NoteId } from '#api/ids';

export type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

export type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };
