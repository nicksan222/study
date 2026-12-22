import { text } from '@study/localization';
import type { StaticMessageKey } from '@study/localization';
import type { Plugin } from 'vite-plus';

import { signInCallbackChannel, signInCallbackPath } from './src/lib/sign-in-callback.ts';

/**
 * Serves the page a provider returns to in an app that runs the server in a Web Worker, where
 * nothing can answer an HTTP redirect. It is a page of its own rather than a client route, so the
 * redirect neither starts a second server nor loads scripts that could report its address.
 */
export function signInCallbackPage(): Plugin {
  let base = '/';

  return {
    name: 'study:sign-in-callback-page',
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `${base}${signInCallbackPath}`) return next();

        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(page());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: signInCallbackPath, source: page() });
    }
  };
}

function page(): string {
  const section = (id: string, message: StaticMessageKey) =>
    `<main id="${id}" role="status"${id === 'waiting' ? '' : ' hidden'}>` +
    `<p>${text('english', message)}</p><p lang="it">${text('italian', message)}</p></main>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Study</title>
<style>
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { display: grid; min-height: 100vh; margin: 0; place-content: center; text-align: center; }
main { padding: 1.5rem; }
</style>
</head>
<body>
${section('waiting', 'SignInReturnToStudy')}
${section('done', 'LlmChatGptBrowserDone')}
${section('failed', 'LlmChatGptBrowserFailed')}
<script>
const query = location.search;
const show = (id) => {
  for (const section of document.querySelectorAll('main')) section.hidden = section.id !== id;
};
const channel = new BroadcastChannel(${JSON.stringify(signInCallbackChannel)});

history.replaceState(null, '', location.pathname);
if (!query || new URLSearchParams(query).has('error')) show('failed');
channel.addEventListener('message', ({ data }) => {
  if (data.accepted !== query) return;
  if (!new URLSearchParams(query).has('error')) show('done');
  window.close();
});
if (query) channel.postMessage({ query });
</script>
</body>
</html>
`;
}
