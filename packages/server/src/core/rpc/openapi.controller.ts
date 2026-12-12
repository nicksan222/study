import { All, Controller, NotFoundException, Get, Req, Res } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError } from '@orpc/server';
import type { AnyRouter } from '@orpc/server';
import { BodyLimitPlugin } from '@orpc/server/node';

import { wireJsonSerializers } from '../../api/wire.ts';
import { MAX_SOURCE_BYTES } from '../../sources/support/sniff.shared.ts';
import { failureOf, throwRpcFailure } from './failures.ts';
import { decodeOpenApiInput } from './openapi-codec.ts';
import { generateOpenApi } from './openapi-document.ts';
import { openApiDocumentRoute, openApiPrefix } from './openapi-metadata.ts';
import { RpcRouterService } from './rpc-router.service.ts';

type NodeRequest = Parameters<OpenAPIHandler<Record<never, never>>['handle']>[0];

type NodeResponse = Parameters<OpenAPIHandler<Record<never, never>>['handle']>[1];

// Size of a maximum source after base64 encoding, plus its JSON envelope.
const maxBodySize = 4 * Math.ceil(MAX_SOURCE_BYTES / 3) + 1024 * 1024;

@Controller(openApiPrefix)
export class OpenApiController implements OnModuleInit {
  private router!: AnyRouter;
  private handler!: OpenAPIHandler<Record<never, never>>;
  private specification?: ReturnType<typeof generateOpenApi>;

  constructor(private readonly routes: RpcRouterService) {}

  onModuleInit(): void {
    this.router = this.routes.build();
    this.handler = new OpenAPIHandler(this.router, {
      customJsonSerializers: wireJsonSerializers,
      plugins: [new BodyLimitPlugin({ maxBodySize })],
      clientInterceptors: [
        onError(throwRpcFailure),
        ({ next, ...call }) =>
          next({
            ...call,
            input: decodeOpenApiInput(call.procedure['~orpc'].inputSchema, call.input)
          })
      ],
      customErrorResponseBodyEncoder: (error) =>
        error.code === 'PAYLOAD_TOO_LARGE'
          ? {
              kind: 'invalid_input',
              message: 'Request body is too large',
              retryAfterMs: null
            }
          : failureOf(error)
    });
  }

  @Get(openApiDocumentRoute)
  document() {
    return (this.specification ??= generateOpenApi(this.router));
  }

  @All('*path')
  async handle(@Req() request: NodeRequest, @Res() response: NodeResponse): Promise<void> {
    const { matched } = await this.handler.handle(request, response, {
      prefix: openApiPrefix,
      context: {}
    });

    if (!matched) throw new NotFoundException('Requested resource was not found');
  }
}
