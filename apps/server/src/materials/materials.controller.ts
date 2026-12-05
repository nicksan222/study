import { RequiresAccount } from '../core/ai/requires-account.guard.ts';
import { Contract } from '../core/rpc/contract.decorator.ts';
import type { CallOptions, ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { MaterialsService } from './materials.service.ts';

type Input<K extends keyof MaterialsService> = MaterialsService[K] extends (
  input: infer I
) => unknown
  ? I
  : never;

@Contract('materials')
export class MaterialsController implements ContractImplementation<'materials'> {
  constructor(private readonly materials: MaterialsService) {}

  count(input: Input<'count'>) {
    return this.materials.count(input);
  }

  exportMaterialVersion(input: Input<'exportMaterialVersion'>) {
    return this.materials.exportMaterialVersion(input);
  }

  previewHistoryPrune(input: Input<'previewHistoryPrune'>) {
    return this.materials.previewHistoryPrune(input);
  }

  requestHistoryPrune(input: Input<'requestHistoryPrune'>) {
    return this.materials.requestHistoryPrune(input);
  }

  historyPrune(input: Input<'historyPrune'>) {
    return this.materials.historyPrune(input);
  }

  retryHistoryPrune(input: Input<'retryHistoryPrune'>) {
    return this.materials.retryHistoryPrune(input);
  }

  previewDeletion(input: Input<'previewDeletion'>) {
    return this.materials.previewDeletion(input);
  }

  requestDeletion(input: Input<'requestDeletion'>) {
    return this.materials.requestDeletion(input);
  }

  deletion(input: Input<'deletion'>) {
    return this.materials.deletion(input);
  }

  retryDeletion(input: Input<'retryDeletion'>) {
    return this.materials.retryDeletion(input);
  }

  activeMaterialGenerations(input: Input<'activeMaterialGenerations'>) {
    return this.materials.activeMaterialGenerations(input);
  }

  materialGeneration(input: Input<'materialGeneration'>) {
    return this.materials.materialGeneration(input);
  }

  cancelMaterialGeneration(input: Input<'cancelMaterialGeneration'>) {
    return this.materials.cancelMaterialGeneration(input);
  }

  @RequiresAccount()
  retryMaterialGeneration(input: Input<'retryMaterialGeneration'>) {
    return this.materials.retryMaterialGeneration(input);
  }

  @RequiresAccount()
  writtenExam(input: Input<'writtenExam'>, { signal }: CallOptions) {
    return this.materials.writtenExam(input, signal);
  }

  @RequiresAccount()
  requestMaterialGeneration(input: Input<'requestMaterialGeneration'>) {
    return this.materials.requestMaterialGeneration(input);
  }

  archive(input: Input<'archive'>) {
    return this.materials.archive(input);
  }

  unarchive(input: Input<'unarchive'>) {
    return this.materials.unarchive(input);
  }

  create(input: Input<'create'>) {
    return this.materials.create(input);
  }

  get(input: Input<'get'>) {
    return this.materials.get(input);
  }

  version(input: Input<'version'>) {
    return this.materials.version(input);
  }

  list(input: Input<'list'>) {
    return this.materials.list(input);
  }

  versions(input: Input<'versions'>) {
    return this.materials.versions(input);
  }
}
