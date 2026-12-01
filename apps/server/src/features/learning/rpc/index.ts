/** @file Maps typed learning RPC requests to the learning service and exposes its browser-safe operations. */

import { LearningRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Learning } from '#server/features/learning/service/index';

export const LearningRpcLive = defineRpc(LearningRpc, { learning: Learning }, ({ learning }) => ({
  'learning.attempt': ({ attemptId }) => learning.attempt(attemptId),
  'learning.findAttempt': ({ attemptId }) => learning.findAttempt(attemptId)
}));
