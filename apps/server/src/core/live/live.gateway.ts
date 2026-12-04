import { Inject } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway
} from '@nestjs/websockets';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { livePath, wire } from '@study/contracts';
import type { Failure, LiveFrame, LiveServerMessage } from '@study/contracts';
import type { WebSocket } from 'ws';

import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { RpcRouterService } from '../rpc/rpc-router.service.ts';
import { LiveRegistryService } from './live-registry.service.ts';

const policyViolation = 1008;

const unknownQuery: Failure = {
  kind: 'not_found',
  message: 'Requested resource was not found',
  retryAfterMs: null
};

const invalidMessage: Failure = {
  kind: 'invalid_input',
  message: 'Invalid operation input',
  retryAfterMs: null
};

interface Subscribe {
  readonly id: number;
  readonly path: readonly string[];
  readonly input: unknown;
}

/** One socket carries every live query of a client, each addressed by a client-chosen id. */
@WebSocketGateway({ path: livePath })
export class LiveGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly origins: ReadonlySet<string>;
  private readonly sockets = new WeakMap<WebSocket, Map<number, () => void>>();

  constructor(
    @Inject(STUDY_OPTIONS) options: StudyOptions,
    private readonly routes: RpcRouterService,
    private readonly registry: LiveRegistryService
  ) {
    this.origins = new Set(options.allowedOrigins);
  }

  handleConnection(
    socket: WebSocket,
    request: { readonly headers: { readonly origin?: string } }
  ): void {
    const origin = request.headers.origin;

    if (origin && !this.origins.has(origin)) {
      socket.close(policyViolation);

      return;
    }

    this.sockets.set(socket, new Map());
  }

  handleDisconnect(socket: WebSocket): void {
    const watches = this.sockets.get(socket);

    this.sockets.delete(socket);

    for (const close of watches?.values() ?? []) close();
  }

  @SubscribeMessage('subscribe')
  subscribe(@ConnectedSocket() socket: WebSocket, @MessageBody() message: Subscribe): void {
    const watches = this.sockets.get(socket);

    if (!watches || !Number.isSafeInteger(message?.id) || watches.has(message.id)) return;

    const { id } = message;
    const send = (frame: LiveFrame<unknown>) => {
      if (socket.readyState !== socket.OPEN) return;

      const payload: LiveServerMessage = { id, frame: wire.serialize(frame) };

      socket.send(JSON.stringify(payload));
    };
    const fail = (failure: Failure) =>
      send({ _tag: 'Snapshot', result: { _tag: 'Failure', failure } });
    const entry = Array.isArray(message.path) ? this.routes.entry(message.path) : undefined;

    if (!entry || entry.policy.kind !== 'query') {
      fail(unknownQuery);

      return;
    }

    let input: unknown;

    try {
      input = wire.deserialize(message.input);
    } catch {
      fail(invalidMessage);

      return;
    }

    watches.set(
      id,
      this.registry.watch(entry.policy, () => entry.invoke(input), send)
    );
  }

  @SubscribeMessage('unsubscribe')
  unsubscribe(
    @ConnectedSocket() socket: WebSocket,
    @MessageBody() message: { readonly id: number }
  ): void {
    const watches = this.sockets.get(socket);
    const close = watches?.get(message?.id);

    if (!close) return;

    watches!.delete(message.id);
    close();
  }
}
