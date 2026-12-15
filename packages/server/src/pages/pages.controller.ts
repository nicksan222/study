import { RequiresAccount } from '#core/ai/requires-account.guard';
import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type {
  ApplyProposalInput,
  KeepProposalInput,
  ProposalKey
} from './dto/apply-proposal.dto.ts';
import type { CreatePageInput, SourceCopyInput } from './dto/create-page.dto.ts';
import type {
  CountPagesInput,
  ListMergesInput,
  ListPagesInput,
  ListVersionsInput
} from './dto/list-pages.dto.ts';
import type {
  ArchivePageInput,
  PageKey,
  PageLink,
  PageMetadataInput,
  VersionKey
} from './dto/page-inputs.dto.ts';
import type {
  DeletePageInput,
  PageHistoryInput,
  RetirePageHistoryInput
} from './dto/retire-page-history.dto.ts';
import type { RestorePageInput, SavePageInput } from './dto/save-page.dto.ts';
import type {
  MergeRequest,
  RetryTransformInput,
  StudyNotesRequest,
  TransformKey,
  TransformRequest
} from './dto/transform-page.dto.ts';
import { PagesService } from './pages.service.ts';
import { PageRetirementService } from './retirement/page-retirement.service.ts';

@Contract('pages')
export class PagesController implements ContractImplementation<'pages'> {
  constructor(
    private readonly pages: PagesService,
    private readonly retirement: PageRetirementService
  ) {}

  count(@Input() input: CountPagesInput) {
    return this.pages.count(input);
  }

  merges(@Input() input: ListMergesInput) {
    return this.pages.merges(input);
  }

  @RequiresAccount()
  merge(@Input() input: MergeRequest) {
    return this.pages.merge(input);
  }

  @RequiresAccount()
  generateStudyNotes(@Input() input: StudyNotesRequest) {
    return this.pages.generateStudyNotes(input);
  }

  @RequiresAccount()
  requestTransform(@Input() input: TransformRequest) {
    return this.pages.requestTransform(input);
  }

  transform(@Input() input: TransformKey) {
    return this.pages.transform(input);
  }

  cancelTransform(@Input() input: TransformKey) {
    return this.pages.cancelTransform(input);
  }

  @RequiresAccount()
  retryTransform(@Input() input: RetryTransformInput) {
    return this.pages.retryTransform(input);
  }

  updateMetadata(@Input() input: PageMetadataInput) {
    return this.pages.updateMetadata(input);
  }

  proposal(@Input() input: ProposalKey) {
    return this.pages.proposal(input);
  }

  applyProposal(@Input() input: ApplyProposalInput) {
    return this.pages.applyProposal(input);
  }

  keepProposal(@Input() input: KeepProposalInput) {
    return this.pages.keepProposal(input);
  }

  create(@Input() input: CreatePageInput) {
    return this.pages.create(input);
  }

  get(@Input() input: PageKey) {
    return this.pages.get(input);
  }

  list(@Input() input: ListPagesInput) {
    return this.pages.list(input);
  }

  version(@Input() input: VersionKey) {
    return this.pages.version(input);
  }

  versions(@Input() input: ListVersionsInput) {
    return this.pages.versions(input);
  }

  save(@Input() input: SavePageInput) {
    return this.pages.save(input);
  }

  restore(@Input() input: RestorePageInput) {
    return this.pages.restore(input);
  }

  copySource(@Input() input: SourceCopyInput) {
    return this.pages.copySource(input);
  }

  archive(@Input() input: ArchivePageInput) {
    return this.pages.archive(input);
  }

  attach(@Input() input: PageLink) {
    return this.pages.attach(input);
  }

  previewHistory(@Input() input: PageHistoryInput) {
    return this.retirement.previewHistory(input);
  }

  retireHistory(@Input() input: RetirePageHistoryInput) {
    return this.retirement.retireHistory(input);
  }

  previewDeletion(@Input() input: PageKey) {
    return this.retirement.previewDeletion(input);
  }

  delete(@Input() input: DeletePageInput) {
    return this.retirement.delete(input);
  }
}
