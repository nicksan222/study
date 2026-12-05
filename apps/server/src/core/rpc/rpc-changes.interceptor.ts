import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { tap } from 'rxjs';

import type { Policy } from '../../api/protocol.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';

export const rpcPolicy = Reflector.createDecorator<Policy>();

/** Successful RPC writes give connected clients a hint to read committed state. */
@Injectable()
export class RpcChangesInterceptor implements NestInterceptor {
  constructor(
    private readonly metadata: Reflector,
    private readonly feed: ChangeFeedService
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const policy = this.metadata.get(rpcPolicy, context.getHandler());

    return policy?.kind === 'mutation'
      ? next.handle().pipe(tap(() => this.feed.publish(policy.changes)))
      : next.handle();
  }
}
