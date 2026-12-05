import { RequiresAccount } from '../core/ai/requires-account.guard.ts';
import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { PageRetirementService } from './page-retirement.service.ts';
import { PagesService } from './pages.service.ts';

type Services = Pick<PagesService, keyof PagesService> &
  Pick<PageRetirementService, keyof PageRetirementService>;

type Input<K extends keyof Services> = Services[K] extends (input: infer I) => unknown ? I : never;

@Contract('pages')
export class PagesController implements ContractImplementation<'pages'> {
  constructor(
    private readonly pages: PagesService,
    private readonly retirement: PageRetirementService
  ) {}

  count(input: Input<'count'>) {
    return this.pages.count(input);
  }

  merges(input: Input<'merges'>) {
    return this.pages.merges(input);
  }

  @RequiresAccount()
  merge(input: Input<'merge'>) {
    return this.pages.merge(input);
  }

  @RequiresAccount()
  generateStudyNotes(input: Input<'generateStudyNotes'>) {
    return this.pages.generateStudyNotes(input);
  }

  @RequiresAccount()
  requestTransform(input: Input<'requestTransform'>) {
    return this.pages.requestTransform(input);
  }

  transform(input: Input<'transform'>) {
    return this.pages.transform(input);
  }

  cancelTransform(input: Input<'cancelTransform'>) {
    return this.pages.cancelTransform(input);
  }

  @RequiresAccount()
  retryTransform(input: Input<'retryTransform'>) {
    return this.pages.retryTransform(input);
  }

  updateMetadata(input: Input<'updateMetadata'>) {
    return this.pages.updateMetadata(input);
  }

  proposal(input: Input<'proposal'>) {
    return this.pages.proposal(input);
  }

  applyProposal(input: Input<'applyProposal'>) {
    return this.pages.applyProposal(input);
  }

  keepProposal(input: Input<'keepProposal'>) {
    return this.pages.keepProposal(input);
  }

  create(input: Input<'create'>) {
    return this.pages.create(input);
  }

  get(input: Input<'get'>) {
    return this.pages.get(input);
  }

  list(input: Input<'list'>) {
    return this.pages.list(input);
  }

  version(input: Input<'version'>) {
    return this.pages.version(input);
  }

  versions(input: Input<'versions'>) {
    return this.pages.versions(input);
  }

  save(input: Input<'save'>) {
    return this.pages.save(input);
  }

  restore(input: Input<'restore'>) {
    return this.pages.restore(input);
  }

  copySource(input: Input<'copySource'>) {
    return this.pages.copySource(input);
  }

  archive(input: Input<'archive'>) {
    return this.pages.archive(input);
  }

  attach(input: Input<'attach'>) {
    return this.pages.attach(input);
  }

  previewHistory(input: Input<'previewHistory'>) {
    return this.retirement.previewHistory(input);
  }

  retireHistory(input: Input<'retireHistory'>) {
    return this.retirement.retireHistory(input);
  }

  previewDeletion(input: Input<'previewDeletion'>) {
    return this.retirement.previewDeletion(input);
  }

  delete(input: Input<'delete'>) {
    return this.retirement.delete(input);
  }
}
