import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';

import type { ServerLink } from '#client/lib/api/index.ts';

import { Providers } from './providers';
import { createAppRouter } from './router';
import { ServerConnection } from './server-connection';
import { DesktopUpdates } from './shell/desktop-updates';

export function App({ transport }: { transport?: ServerLink } = {}) {
  const [router] = useState(createAppRouter);

  return (
    <Providers
      transport={transport}
      renderApp={(children) => (
        <DesktopUpdates
          renderRecovery={(updateAction) => (
            <ServerConnection
              updateAction={updateAction}
              onReconnect={() => {
                void router.invalidate();
              }}
              onReload={() =>
                router.navigate({
                  href: router.history.location.href,
                  reloadDocument: true,
                  replace: true
                })
              }
            >
              {children}
            </ServerConnection>
          )}
        />
      )}
    >
      <RouterProvider router={router} />
    </Providers>
  );
}
