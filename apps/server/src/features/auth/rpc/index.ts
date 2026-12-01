/** @file Maps the browser-safe authentication RPC requests to the auth service operations. */

import { AuthRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Auth } from '#server/features/auth/service/index';

export const AuthRpcLive = defineRpc(AuthRpc, { auth: Auth }, () => ({}));
