import { Injectable } from '@nestjs/common';

import { loopbackCallbackUrlSchema } from '#auth/api';

import {
  loopbackPortBusy,
  SignInCallbackListener
} from '../providers/chatgpt/signin-callback-listener.ts';
import type { SignInCallbackListening } from '../providers/chatgpt/signin-callback-listener.ts';

function serve(respond: (params: URLSearchParams) => Response, port: number) {
  try {
    return Bun.serve({
      hostname: '127.0.0.1',
      port,
      idleTimeout: 30,
      maxRequestBodySize: 16 * 1024,
      fetch: (request) => {
        const url = new URL(request.url);

        if (url.pathname !== '/auth/callback') return new Response(null, { status: 404 });

        return respond(url.searchParams);
      }
    });
  } catch (error) {
    if (port !== 0 && (error as { code?: unknown } | null)?.code === 'EADDRINUSE')
      throw loopbackPortBusy(port, error);

    throw error;
  }
}

@Injectable()
export class BunSignInCallbackListener extends SignInCallbackListener {
  receives(callbackUrl: string): boolean {
    return loopbackCallbackUrlSchema.safeParse(callbackUrl).success;
  }

  listen(respond: (params: URLSearchParams) => Response, port = 0): SignInCallbackListening {
    const server = serve(respond, port);

    return {
      url: `http://127.0.0.1:${server.port}/auth/callback`,
      stop: () => void server.stop(false)
    };
  }
}
