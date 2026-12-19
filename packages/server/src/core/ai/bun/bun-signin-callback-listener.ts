import { Injectable } from '@nestjs/common';

import { SignInCallbackListener } from '../providers/chatgpt/signin-callback-listener.ts';
import type { SignInCallbackListening } from '../providers/chatgpt/signin-callback-listener.ts';

@Injectable()
export class BunSignInCallbackListener extends SignInCallbackListener {
  listen(respond: (params: URLSearchParams) => Response): SignInCallbackListening {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      idleTimeout: 30,
      maxRequestBodySize: 16 * 1024,
      fetch: (request) => {
        const url = new URL(request.url);

        if (url.pathname !== '/auth/callback') return new Response(null, { status: 404 });

        return respond(url.searchParams);
      }
    });

    return {
      url: `http://127.0.0.1:${server.port}/auth/callback`,
      stop: () => void server.stop(false)
    };
  }
}
