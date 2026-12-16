import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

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

  create(@Input() { id }: CreateRecordingInput) {
    return this.recordings.create(id);
  }

  append(@Input() input: AppendRecordingInput) {
    return this.recordings.append(input);
  }

  get(@Input() { id }: RecordingIdInput) {
    return this.recordings.get(id);
  }

  list(@Input() input: RecordingPageInput) {
    return this.recordings.list(input);
  }

  delete(@Input() { id }: RecordingIdInput) {
    return this.recordings.delete(id);
  }

  recordingPost(@Input() input: RecordingPostInput) {
    return this.recordings.recordingPost(input);
  }

  postRecording(@Input() input: PostRecordingInput) {
    return this.recordings.postRecording(input);
  }
}
