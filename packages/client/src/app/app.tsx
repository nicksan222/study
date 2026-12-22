import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';

import type { ServerLink } from '#client/lib/api/index.ts';
import { rememberedLocale } from '#client/lib/i18n.tsx';

import { Providers } from './providers';
import { createAppRouter } from './router';
import { ServerConnection } from './server-connection';
import { DesktopUpdates } from './shell/desktop-updates';

export function App({ transport }: { transport?: ServerLink } = {}) {
  const [router] = useState(createAppRouter);
  const [locale] = useState(rememberedLocale);

  return (
    <Providers
      transport={transport}
      locale={locale}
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
