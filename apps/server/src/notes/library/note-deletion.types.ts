import type { ErrorKind } from '../../api/errors.ts';
import type { NoteId } from '../../api/ids.ts';

export type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

export type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };
