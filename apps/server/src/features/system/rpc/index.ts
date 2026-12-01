/** @file Binds system health, search, and worker lifecycle RPC operations to the system service. */

import { SystemRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { System } from '#server/features/system/service/index';

export const SystemRpcLive = defineRpc(SystemRpc, { system: System }, ({ system }) => ({
  'system.listBackups': () => system.backups()
}));
