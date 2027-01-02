import type { SignInAttempt } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import { prepareSignInBrowser, signInOptions } from '#client/lib/host.ts';
import type { SignInBrowser, SignInProvider } from '#client/lib/host.ts';

import { useAvailableModels } from './use-available-models.ts';
import { useProviderSettings } from './use-provider-settings';

function useAiSettings() {
  const status = useQuery(orpc.auth.status.queryOptions({ input: {} }));
  const providers = useQuery(orpc.auth.providers.queryOptions({ input: {} }));
  const settings = useQuery(orpc.settings.llmSettings.queryOptions({ input: {} }));
  const data = configurationData(status.data, providers.data, settings.data);
  const signIn = useAccountSignIn();
  const signOut = useMutation(orpc.auth.signOut.mutationOptions());
  const models = useProviderSettings(data);
  const queries = [status, providers, settings];
  const unread = queries.some((query) => query.isError);
  const updateFailed = signIn.error || signOut.isError || models.error;

  return {
    ...signIn,
    data,
    loading: queries.some((query) => query.isPending),
    pending: signIn.pending || signOut.isPending || models.pending,
    error: unread || updateFailed,
    /** The error is only that the configuration could not be read: nothing the student changed failed. */
    unreadable: unread && !updateFailed,
    retry: () => {
      signIn.retry();
      signOut.reset();
      models.retry();
      queries.forEach((query) => query.refetch());
    },
    signOut: () => {
      // Signing out keeps the account in view instead of falling back to another provider.
      models.selectCredentialProvider(models.credentialProvider);
      void signOut.mutateAsync({}).catch(() => {});
    },
    credentialProvider: models.credentialProvider,
    selectCredentialProvider: models.selectCredentialProvider,
    setSetup: models.setSetup,
    saveApiKey: models.saveApiKey
  };
}

export function useModelSettings() {
  const model = useAiSettings();
  const available = useAvailableModels(model.data);
  const catalog = useQuery(
    orpc.settings.modelCatalog.queryOptions({ input: {}, enabled: available.length > 0 })
  );
  const refresh = useMutation(orpc.settings.refreshModelCatalog.mutationOptions());
  const providerControl = useRef<HTMLButtonElement>(null);
  const connected = available.map(({ id }) => id).join();
  const refreshCatalog = useEffectEvent(() => refresh.mutate({}));

  // Each account sees its own catalog, so connecting another one refreshes it too.
  useEffect(() => {
    if (connected) refreshCatalog();
  }, [connected]);

  return {
    ...model,
    available,
    /** Where the model picker sends someone who wants to connect another provider. */
    providerControl,
    suggestions: catalog.data?.suggestions,
    recommendations: catalog.data?.recommendations,
    refreshing: refresh.isPending,
    catalogError:
      catalog.isError ||
      refresh.isError ||
      refresh.data?.apiAvailable === false ||
      refresh.data?.chatAvailable === false,
    retryCatalog: () => {
      void catalog.refetch();
      refresh.mutate({});
    }
  };
}

export type ModelSettings = ReturnType<typeof useModelSettings>;

function useAccountSignIn() {
  const [attempt, setAttempt] = useState<SignInAttempt>();
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [startError, setStartError] = useState<unknown>();
  const [browserError, setBrowserError] = useState(false);
  const browser = useRef<SignInBrowser | undefined>(undefined);
  const owned = useRef<SignInAttempt | undefined>(undefined);
  const mounted = useRef(true);
  const start = useMutation(orpc.auth.startSignIn.mutationOptions());
  const receive = useMutation(orpc.auth.receiveSignInCallback.mutationOptions());
  const finish = useMutation(orpc.auth.finishSignIn.mutationOptions());
  const cancel = useMutation(orpc.auth.cancelSignIn.mutationOptions());

  function closeBrowser() {
    browser.current?.close();
    browser.current = undefined;
  }

  const cancelOwned = useEffectEvent(() => {
    if (owned.current)
      void cancel.mutateAsync({ attemptId: owned.current.attemptId }).catch(() => {});
  });

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      closeBrowser();

      cancelOwned();
    };
  }, []);
  const mutations = [start, finish, cancel];

  /** `reconsent` asks again for plan use the user left off; only ChatGPT has that choice. */
  function startSignIn(provider: SignInProvider = 'chatgpt', reconsent = false) {
    finish.reset();
    cancel.reset();
    setBrowserError(false);
    setStartError(undefined);
    setPopupBlocked(false);
    let options: ReturnType<typeof signInOptions>;

    try {
      options = signInOptions(provider);
    } catch (error) {
      setStartError(error);

      return;
    }

    browser.current = prepareSignInBrowser((query) => receive.mutateAsync({ query }));

    void start
      .mutateAsync({ ...options, provider, ...(reconsent && { reconsent }) })
      .then(completeAttempt)
      .catch(() => {
        owned.current = undefined;
        closeBrowser();
      });
  }

  function releaseAttempt(value: SignInAttempt) {
    if (owned.current !== value) return;

    owned.current = undefined;

    if (mounted.current) setAttempt(undefined);

    closeBrowser();
  }

  async function completeAttempt(value: SignInAttempt) {
    if (!mounted.current) {
      await cancel.mutateAsync({ attemptId: value.attemptId });

      return;
    }

    owned.current = value;

    try {
      const opened = (await browser.current?.open(value.url)) ?? false;

      if (!mounted.current || owned.current !== value) return;

      setAttempt(value);
      setPopupBlocked(!opened);
      await finish.mutateAsync({ attemptId: value.attemptId });
    } catch {
      if (owned.current === value) setBrowserError(true);

      await cancel.mutateAsync({ attemptId: value.attemptId }).catch(() => {});
    } finally {
      releaseAttempt(value);
    }
  }

  return {
    signInUnsupported: [start.error, startError].some(unsupported),
    pending: [start.isPending, attempt !== undefined && finish.isPending, cancel.isPending].some(
      Boolean
    ),
    error:
      mutations.some((mutation) => mutation.isError) || browserError || startError !== undefined,
    cancelling: cancel.isPending,
    attempt,
    popupBlocked,
    retry: () => {
      mutations.forEach((mutation) => mutation.reset());
      setBrowserError(false);
      setStartError(undefined);
    },
    start: startSignIn,
    cancel: () => {
      if (!attempt) return;

      void cancel
        .mutateAsync({ attemptId: attempt.attemptId })
        .then(() => {
          owned.current = undefined;
          setAttempt(undefined);
          closeBrowser();
          finish.reset();
          start.reset();
        })
        .catch(() => {});
    }
  };
}

export type AiSettingsModel = ReturnType<typeof useAiSettings>;

function unsupported(error: unknown) {
  return (
    typeof error === 'object' && error !== null && 'kind' in error && error.kind === 'unsupported'
  );
}

function configurationData(
  status: AiConfiguration['status'] | undefined,
  providers: AiConfiguration['providers'] | undefined,
  settings: AiConfiguration['settings'] | undefined
): AiConfiguration | undefined {
  return status && providers && settings ? { status, providers, settings } : undefined;
}
