import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';

import type {
  AppendRecordingInput,
  CreateRecordingInput,
  PostRecordingInput,
  RecordingIdInput,
  RecordingPostInput
} from './dto/recording-inputs.dto.ts';
import type { RecordingPageInput } from './dto/recording-page.dto.ts';
import { RecordingsService } from './recordings.service.ts';

@Contract('recordings')
export class RecordingsController implements ContractImplementation<'recordings'> {
  constructor(private readonly recordings: RecordingsService) {}

  create({ id }: CreateRecordingInput) {
    return this.recordings.create(id);
  }

  append(input: AppendRecordingInput) {
    return this.recordings.append(input);
  }

  get({ id }: RecordingIdInput) {
    return this.recordings.get(id);
  }

  list(input: RecordingPageInput) {
    return this.recordings.list(input);
  }

  delete({ id }: RecordingIdInput) {
    return this.recordings.delete(id);
  }

  recordingPost(input: RecordingPostInput) {
    return this.recordings.recordingPost(input);
  }

  postRecording(input: PostRecordingInput) {
    return this.recordings.postRecording(input);
  }
}
