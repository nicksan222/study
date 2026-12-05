import { TooltipProvider, ToastProvider } from '@study/ui';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  RouterContextProvider
} from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import type {
  render,
  renderHook,
  screen,
  cleanup,
  fireEvent,
  within,
  createEvent
} from '@testing-library/react';
import type { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { test as baseTest, vi } from 'vite-plus/test';
import type { TestAPI, TestContext } from 'vite-plus/test';

import { configureRpcTransport } from '#client/lib/api/index.ts';
import { createRpcScenario } from '#client/lib/api/testing.tsx';
import type {
  RpcFixtureValues,
  rpcHandlersTransport,
  rpcTestTransport,
  rpcValuesTransport
} from '#client/lib/api/testing.tsx';
import { LanguageProvider, useI18n } from '#client/lib/i18n.tsx';
import type { Locale } from '#client/lib/i18n.tsx';

import { pageTestValues } from './page-values';
import { createReactHarness } from './react.ts';
import { createRenderInRouter } from './render-in-router';

function ScenarioToasts({ children }: { children: ReactNode }) {
  const { t } = useI18n();

  return (
    <ToastProvider closeLabel={t('Close')} viewportLabel={t('NotificationsLabel')}>
      {children}
    </ToastProvider>
  );
}

const testScenario = baseTest
  .extend('moduleMocks', ({ task: _task }, { onCleanup }) => {
    const registrations = new DisposableStack();

    vi.resetModules();
    registrations.defer(() => vi.resetModules());
    registrations.defer(() => vi.restoreAllMocks());
    registrations.defer(() => vi.unstubAllGlobals());
    registrations.defer(() => vi.unstubAllEnvs());
    onCleanup(() => registrations.dispose());

    return registrations;
  })
  .extend('locale', 'english' as Locale)
  .extend('rpc', ({ task: _task }, { onCleanup }) => {
    const rpc = createRpcScenario();
    const release = configureRpcTransport(rpc.transport);

    onCleanup(() => {
      try {
        rpc.verify();
      } finally {
        release();
      }
    });

    return {
      ...rpc,
      givenWorkspace(locale: Locale = 'english') {
        rpc.given(pageTestValues(locale));
      },
      async update(values: Parameters<typeof rpc.update>[0]) {
        await act(async () => {
          await rpc.update(values);
        });
      }
    };
  });

function ownView(
  view: ReturnType<typeof createReactHarness>,
  rpc: ReturnType<typeof createRpcScenario>,
  previousLanguage: string
) {
  return async () => {
    try {
      view.close();
      await waitFor(() => {
        if (rpc.activeSubscriptions()) throw new Error('RPC subscriptions did not close');
      });
    } finally {
      document.documentElement.lang = previousLanguage;
    }
  };
}

/** Components and hooks receive a memory router, localization, UI providers and controlled RPC. */
const withReact = testScenario.extend(
  'react',
  async ({ rpc, locale, moduleMocks: _mocks }, { onCleanup }) => {
    const previousLanguage = document.documentElement.lang;
    const router = createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ['/'] })
    });

    await router.load();
    const view = createReactHarness(({ children }) => (
      <rpc.wrapper>
        <LanguageProvider locale={locale}>
          <TooltipProvider>
            <ScenarioToasts>
              <RouterContextProvider router={router}>{children}</RouterContextProvider>
            </ScenarioToasts>
          </TooltipProvider>
        </LanguageProvider>
      </rpc.wrapper>
    ));

    onCleanup(async () => {
      try {
        await ownView(view, rpc, previousLanguage)();
      } finally {
        router.history.destroy();
      }
    });

    return view;
  }
);

/** Full application routes receive production providers and a bounded explicit set of empty snapshots. */
const withPage = withReact.extend('page', ({ rpc, locale, moduleMocks: _mocks }, { onCleanup }) => {
  rpc.givenWorkspace(locale);
  const cleanup = new AsyncDisposableStack();
  const histories = new DisposableStack();
  const previousLanguage = document.documentElement.lang;
  let selectedLocale = locale;
  let closed = false;
  let release = () => {};
  let application: Awaited<ReturnType<typeof load>> | undefined;
  let loading: ReturnType<typeof load> | undefined;

  async function load() {
    const [{ Providers }, { createAppRouter }] = await Promise.all([
      import('#client/app/providers.tsx'),
      import('#client/app/router.ts')
    ]);

    release = configureRpcTransport(rpc.transport);

    return { Providers, createAppRouter };
  }

  cleanup.defer(async () => {
    try {
      await loading;
    } finally {
      release();
    }
  });
  cleanup.defer(() => histories.dispose());

  const view = createReactHarness(({ children }) => {
    if (!application) throw new ReferenceError('Open the page before rendering its providers');

    const { Providers } = application;

    return (
      <Providers locale={selectedLocale} transport={rpc.transport}>
        {children}
      </Providers>
    );
  });

  cleanup.defer(ownView(view, rpc, previousLanguage));

  const close = () => {
    closed = true;

    return cleanup.disposeAsync();
  };

  onCleanup(close);

  return {
    user: view.user,
    screen: view.screen,
    close,
    async open(path: string, options: { locale?: Locale; values?: RpcFixtureValues } = {}) {
      if (closed) throw new ReferenceError('Page scenario is closed');

      application = await (loading ??= load());

      if (closed) throw new ReferenceError('Page scenario is closed');

      selectedLocale = options.locale ?? locale;

      if (options.locale)
        rpc.given({
          'settings.appSettings': pageTestValues(selectedLocale)['settings.appSettings']
        });

      if (options.values) rpc.given(options.values);

      const router = application.createAppRouter(createMemoryHistory({ initialEntries: [path] }));

      histories.defer(() => router.history.destroy());

      return { ...view.render(<RouterProvider router={router} />), router, notify: rpc.notify };
    }
  };
});

const withAssistant = withPage.extend(
  'assistant',
  async ({ moduleMocks: _mocks }, { onCleanup }) => {
    const { createAssistantHarness } = await import('./assistant.tsx');
    const assistant = createAssistantHarness();

    onCleanup(() => assistant.close());

    return assistant;
  }
);

export const test = withAssistant.extend('renderInRouter', ({ task: _task }, { onCleanup }) =>
  createRenderInRouter(onCleanup)
);

type ScenarioFixtures<T> = T extends TestAPI<infer Fixtures> ? Fixtures : never;

/** Tools passed explicitly to test helpers alongside native scenario fixtures. */
export type ClientTestContext = TestContext &
  ScenarioFixtures<typeof test> & {
    act: typeof act;
    waitFor: typeof waitFor;
    render: typeof render;
    renderHook: typeof renderHook;
    screen: typeof screen;
    cleanup: typeof cleanup;
    fireEvent: typeof fireEvent;
    within: typeof within;
    createEvent: typeof createEvent;
    userEvent: typeof userEvent;
    vi: typeof vi;
    createRpcScenario: typeof createRpcScenario;
    rpcHandlersTransport: typeof rpcHandlersTransport;
    rpcTestTransport: typeof rpcTestTransport;
    rpcValuesTransport: typeof rpcValuesTransport;
  };
