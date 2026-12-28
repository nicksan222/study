import { Contract, Input } from '#core/rpc';
import type { ContractImplementation } from '#core/rpc';

import type {
  ComposeShortInput,
  CreateShortsInput,
  RedrawShortInput,
  ShortKey,
  ShortRequestKey,
  ShortsPageInput
} from './dto/shorts.dto.ts';
import { ShortsService } from './shorts.service.ts';

@Contract('shorts')
export class ShortsController implements ContractImplementation<'shorts'> {
  constructor(private readonly shorts: ShortsService) {}

  create(@Input() input: CreateShortsInput) {
    return this.shorts.create(input);
  }

  compose(@Input() input: ComposeShortInput) {
    return this.shorts.compose(input);
  }

  guide() {
    return this.shorts.guide();
  }

  list(@Input() input: ShortsPageInput) {
    return this.shorts.list(input);
  }

  get(@Input() { id }: ShortKey) {
    return this.shorts.get(id);
  }

  requests() {
    return this.shorts.requests();
  }

  video(@Input() { id }: ShortKey) {
    return this.shorts.video(id);
  }

  poster(@Input() { id }: ShortKey) {
    return this.shorts.poster(id);
  }

  redraw(@Input() input: RedrawShortInput) {
    return this.shorts.redraw(input);
  }

  retry(@Input() { requestId }: ShortRequestKey) {
    return this.shorts.retry(requestId);
  }

  markSeen(@Input() { id }: ShortKey) {
    return this.shorts.markSeen(id);
  }

  delete(@Input() { id }: ShortKey) {
    return this.shorts.delete(id);
  }

  deleteRequest(@Input() { requestId }: ShortRequestKey) {
    return this.shorts.deleteRequest(requestId);
  }

  storage() {
    return this.shorts.storage();
  }

  availability() {
    return this.shorts.availability();
  }
}
