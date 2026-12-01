/** @file Maps typed material RPC requests to the materials service. */

import { MaterialsRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Materials } from '#server/features/materials/service/index';

export const MaterialsRpcLive = defineRpc(
  MaterialsRpc,
  { materials: Materials },
  ({ materials }) => ({
    'materials.materialGeneration': (value) =>
      materials.materialGeneration({ ...value, verifyOnly: true }),
    'materials.retryMaterialGeneration': materials.retryMaterialGenerationOnce
  })
);
