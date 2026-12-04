import { All, Controller, Req, Res } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { RPCHandler } from '@orpc/server/node';
import { StudyError, wireJsonSerializers } from '@study/contracts';

import { toORPCError } from './failures.ts';
import { RpcRouterService } from './rpc-router.service.ts';

type NodeRequest = Parameters<RPCHandler<Record<never, never>>['handle']>[0];

type NodeResponse = Parameters<RPCHandler<Record<never, never>>['handle']>[1];

/** Serves every contract procedure over oRPC's HTTP protocol under `/rpc`. */
@Controller('rpc')
export class RpcController implements OnModuleInit {
  private handler!: RPCHandler<Record<never, never>>;

  constructor(private readonly routes: RpcRouterService) {}

  onModuleInit(): void {
    this.handler = new RPCHandler(this.routes.router, {
      customJsonSerializers: wireJsonSerializers,
      clientInterceptors: [
        async ({ next }) => {
          try {
            return await next();
          } catch (error) {
            throw toORPCError(error);
          }
        }
      ]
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
