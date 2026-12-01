/** @file Binds provider discovery and durable imports to typed RPC contracts. */

import { IntegrationsRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Integrations } from '#server/features/integrations/service/index';

export const IntegrationsRpcLive = defineRpc(
  IntegrationsRpc,
  { integrations: Integrations },
  () => ({})
);
