/** @file Exposes material and version catalog reads. */

import { useStore } from '@study/server';

import { MaterialsStore, MaterialVersionsStore } from '#server/features/materials/store/index';

export function* materialCatalogOperations() {
  const materials = yield* useStore(MaterialsStore);
  const versions = yield* useStore(MaterialVersionsStore);

  return {
    material: materials.material,
    findMaterial: materials.findMaterial,
    materials: materials.materials,
    count: materials.count,
    materialVersion: versions.materialVersion,
    findMaterialVersion: versions.findMaterialVersion,
    materialVersions: versions.materialVersions
  };
}
