import type { ProxyOptions } from 'vite-plus';

/** Same-origin browser transport for the server's RPC endpoint. */
export function studyRpcProxy(target: string): Record<string, ProxyOptions> {
  return {
    '/auth/callback': { target },
    '/rpc': {
      target,
      configure: (proxy) => {
        proxy.on('proxyReq', (request, incoming) => {
          const origin = incoming.headers.origin;

          if (origin && sameOrigin(origin, incoming.headers.host)) request.removeHeader('origin');
        });
        // A server that stops mid-stream must end the browser's response too, or the change
        // stream waits on a dead connection instead of reconnecting.
        proxy.on('proxyRes', (upstream, _incoming, response) => {
          upstream.once('close', () => {
            if (!upstream.complete) response.destroy();
          });
        });
      }
    }
  };
}

function sameOrigin(origin: string, host: string | undefined): boolean {
  try {
    const url = new URL(origin);

    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === host;
  } catch {
    return false;
  }
}
