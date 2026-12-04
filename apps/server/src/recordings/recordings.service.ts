import { Injectable } from '@nestjs/common';
import type {
  AppendRecordingInput,
  MessageId,
  NoteId,
  PostRecordingInput,
  ProjectId,
  RecordingId,
  RecordingPage,
  RecordingPageInput,
  RecordingPost,
  RecordingPostInput,
  RecordingView,
  SourceId
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

export type RecordingPostSnapshot = RecordingPost & {
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly durationMs: number;
};

export interface FinishRecordingPostInput {
  readonly requestId: string;
  readonly sourceId: SourceId;
  readonly messageId: MessageId;
}

export interface CopyRecordingsInput {
  readonly noteIds: readonly NoteId[];
  readonly targetNoteId: NoteId;
}

export interface RecordingCopy {
  readonly originalId: RecordingId;
  readonly copiedId: RecordingId;
}

@Injectable()
export class RecordingsService {
  create(_id: NoteId): RecordingView {
    throw new Error('Not implemented');
  }

  append(_input: AppendRecordingInput): void {
    throw new Error('Not implemented');
  }

  get(_id: RecordingId): RecordingView {
    throw new Error('Not implemented');
  }

  list(_input: RecordingPageInput): RecordingPage {
    throw new Error('Not implemented');
  }

  delete(_id: RecordingId): boolean {
    throw new Error('Not implemented');
  }

  recordingPost(_input: RecordingPostInput): RecordingPost {
    throw new Error('Not implemented');
  }

  postRecording(_input: PostRecordingInput): RecordingPost {
    throw new Error('Not implemented');
  }

  recordingPostSnapshot(_input: RecordingPostInput): RecordingPostSnapshot {
    throw new Error('Not implemented');
  }

  finishRecordingPost(_input: FinishRecordingPostInput): RecordingPost {
    throw new Error('Not implemented');
  }

  copyNotes(_tx: Transaction, _input: CopyRecordingsInput): RecordingCopy[] {
    throw new Error('Not implemented');
  }
}
