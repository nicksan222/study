import { createBrowserHistory, createRouter, stringifySearchWith } from '@tanstack/react-router';

import { routerOrigin } from '../lib/host';
import { projectUrlRewrite } from '../lib/navigation/project-urls';
import { routeTree } from '../routeTree.gen';
import { RouteError, RoutePending } from './shell/route-feedback';

export function createAppRouter(history = createBrowserHistory()) {
  const router = createRouter({
    routeTree,
    // An app can be served under a path, as the web app is on GitHub Pages.
    basepath: import.meta.env.BASE_URL,
    origin: routerOrigin(),
    rewrite: projectUrlRewrite,
    history,
    context: {},
    defaultViewTransition: false,
    defaultPendingComponent: RoutePending,
    defaultErrorComponent: RouteError,
    // IDs are 64-bit decimal strings; JSON search parsing would lose precision.
    parseSearch: (search) => Object.fromEntries(new URLSearchParams(search)),
    stringifySearch: stringifySearchWith(String)
  });

  router.subscribe('onBeforeLoad', () => {
    // Root zoom must settle before snapshots; zoomed Chromium snapshots can fail prepaint.
    router.update({
      ...router.options,
      defaultViewTransition:
        document.documentElement.style.zoom === '100%' &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    });
  });

  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
