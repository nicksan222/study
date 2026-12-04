import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';

import type { RpcTransport } from '#client/lib/api/client.ts';

import { Providers } from './providers';
import { createAppRouter } from './router';
import { ServerConnection } from './server-connection';
import { DesktopUpdates } from './shell/desktop-updates';

export function App({ transport }: { transport?: RpcTransport } = {}) {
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
