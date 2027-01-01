import { RequiresAccount } from '#core/ai';
import { Contract, Input } from '#core/rpc';
import type { ContractImplementation } from '#core/rpc';

import type {
  ComposeShortInput,
  CreateShortsInput,
  MoreShortsInput,
  RedrawShortInput,
  ShortKey,
  ShortRequestKey,
  ShortsPageInput,
  ShortsStartInput
} from './dto/shorts.dto.ts';
import { ShortsFeedService } from './shorts-feed.service.ts';
import { ShortsService } from './shorts.service.ts';

@Contract('shorts')
export class ShortsController implements ContractImplementation<'shorts'> {
  constructor(
    private readonly shorts: ShortsService,
    private readonly feed: ShortsFeedService
  ) {}

  @RequiresAccount()
  create(@Input() input: CreateShortsInput) {
    return this.shorts.create(input);
  }

  @RequiresAccount()
  more(@Input() input: MoreShortsInput) {
    return this.feed.more(input);
  }

  compose(@Input() input: ComposeShortInput) {
    return this.shorts.compose(input);
  }

  guide() {
    return this.shorts.guide();
  }

  list(@Input() input: ShortsPageInput) {
    return this.feed.list(input);
  }

  start(@Input() { projectId }: ShortsStartInput) {
    return this.feed.start(projectId);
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

  watched(@Input() { id }: ShortKey) {
    return this.feed.watched(id);
  }

  redraw(@Input() input: RedrawShortInput) {
    return this.shorts.redraw(input);
  }

  @RequiresAccount()
  retry(@Input() { requestId }: ShortRequestKey) {
    return this.shorts.retry(requestId);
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
