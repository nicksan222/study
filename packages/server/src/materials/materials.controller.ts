import { RequiresAccount } from '#core/ai/requires-account.guard';
import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation, ContractInput } from '#core/rpc/contract.decorator';
import { Input, Signal } from '#core/rpc/input.decorator';

import { MaterialRetirementService } from './material-retirement.service.ts';
import { MaterialsService } from './materials.service.ts';

type MaterialsInput<K extends keyof ContractImplementation<'materials'>> = ContractInput<
  'materials',
  K
>;

@Contract('materials')
export class MaterialsController implements ContractImplementation<'materials'> {
  constructor(
    private readonly materials: MaterialsService,
    private readonly retirement: MaterialRetirementService
  ) {}

  count(@Input() input: MaterialsInput<'count'>) {
    return this.materials.count(input);
  }

  exportMaterialVersion(@Input() input: MaterialsInput<'exportMaterialVersion'>) {
    return this.materials.exportMaterialVersion(input);
  }

  previewHistoryPrune(@Input() input: MaterialsInput<'previewHistoryPrune'>) {
    return this.retirement.previewHistoryPrune(input);
  }

  requestHistoryPrune(@Input() input: MaterialsInput<'requestHistoryPrune'>) {
    return this.retirement.requestHistoryPrune(input);
  }

  historyPrune(@Input() input: MaterialsInput<'historyPrune'>) {
    return this.retirement.historyPrune(input);
  }

  retryHistoryPrune(@Input() input: MaterialsInput<'retryHistoryPrune'>) {
    return this.retirement.retryHistoryPrune(input);
  }

  previewDeletion(@Input() input: MaterialsInput<'previewDeletion'>) {
    return this.retirement.previewDeletion(input);
  }

  requestDeletion(@Input() input: MaterialsInput<'requestDeletion'>) {
    return this.retirement.requestDeletion(input);
  }

  deletion(@Input() input: MaterialsInput<'deletion'>) {
    return this.retirement.deletion(input);
  }

  retryDeletion(@Input() input: MaterialsInput<'retryDeletion'>) {
    return this.retirement.retryDeletion(input);
  }

  activeMaterialGenerations(@Input() input: MaterialsInput<'activeMaterialGenerations'>) {
    return this.materials.activeMaterialGenerations(input);
  }

  materialGeneration(@Input() input: MaterialsInput<'materialGeneration'>) {
    return this.materials.materialGeneration(input);
  }

  cancelMaterialGeneration(@Input() input: MaterialsInput<'cancelMaterialGeneration'>) {
    return this.materials.cancelMaterialGeneration(input);
  }

  @RequiresAccount()
  retryMaterialGeneration(@Input() input: MaterialsInput<'retryMaterialGeneration'>) {
    return this.materials.retryMaterialGeneration(input);
  }

  @RequiresAccount()
  writtenExam(@Input() input: MaterialsInput<'writtenExam'>, @Signal() signal?: AbortSignal) {
    return this.materials.writtenExam(input, signal);
  }

  @RequiresAccount()
  requestMaterialGeneration(@Input() input: MaterialsInput<'requestMaterialGeneration'>) {
    return this.materials.requestMaterialGeneration(input);
  }

  archive(@Input() input: MaterialsInput<'archive'>) {
    return this.materials.archive(input);
  }

  unarchive(@Input() input: MaterialsInput<'unarchive'>) {
    return this.materials.unarchive(input);
  }

  create(@Input() input: MaterialsInput<'create'>) {
    return this.materials.create(input);
  }

  get(@Input() input: MaterialsInput<'get'>) {
    return this.materials.get(input);
  }

  version(@Input() input: MaterialsInput<'version'>) {
    return this.materials.version(input);
  }

  list(@Input() input: MaterialsInput<'list'>) {
    return this.materials.list(input);
  }

  versions(@Input() input: MaterialsInput<'versions'>) {
    return this.materials.versions(input);
  }
}
