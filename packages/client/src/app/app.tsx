import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';

import type { ServerLink } from '#client/lib/api/index.ts';
import { deviceLocaleHint, startingLocale } from '#client/lib/i18n.tsx';

import { Providers } from './providers';
import { createAppRouter } from './router';
import { ServerConnection } from './server-connection';
import { DesktopUpdates } from './shell/desktop-updates';

/**
 * The worker build keeps the saved language in its in-browser database, which another tab can
 * hold or this build cannot open, so this device remembers it for the screens shown meanwhile.
 */
const localeHint = import.meta.env.MODE === 'worker' ? deviceLocaleHint() : undefined;

export function App({ transport }: { transport?: ServerLink } = {}) {
  const [router] = useState(createAppRouter);
  const [locale] = useState(() =>
    import.meta.env.MODE === 'worker' ? startingLocale(localeHint, navigator.languages) : undefined
  );

  return (
    <Providers
      transport={transport}
      locale={locale}
      localeHint={localeHint}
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
