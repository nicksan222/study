import { All, Controller, Req, Res } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { onError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';

import { StudyError } from '../../api/errors.ts';
import { wireJsonSerializers } from '../../api/wire.ts';
import { throwRpcFailure } from './failures.ts';
import { RpcRouterService } from './rpc-router.service.ts';

type NodeRequest = Parameters<RPCHandler<Record<never, never>>['handle']>[0];

type NodeResponse = Parameters<RPCHandler<Record<never, never>>['handle']>[1];

/** The browser's RPCLink needs RPCHandler's wire codec. Nest's @Implement uses the OpenAPI codec. */
@Controller('rpc')
export class RpcController implements OnModuleInit {
  private handler!: RPCHandler<Record<never, never>>;

  constructor(private readonly routes: RpcRouterService) {}

  onModuleInit(): void {
    this.handler = new RPCHandler(this.routes.build(), {
      customJsonSerializers: wireJsonSerializers,
      clientInterceptors: [onError(throwRpcFailure)]
    });
  }

  @All('*path')
  async handle(@Req() request: NodeRequest, @Res() response: NodeResponse): Promise<void> {
    const { matched } = await this.handler.handle(request, response, {
      prefix: '/rpc',
      context: {}
    });

    if (!matched) throw new StudyError('not_found', 'Requested resource was not found');
  }
}
