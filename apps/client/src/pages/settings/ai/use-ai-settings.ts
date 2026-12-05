import type { SignInAttempt } from '@study/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import { prepareSignInBrowser, signInOptions } from '#client/lib/host.ts';
import type { SignInBrowser } from '#client/lib/host.ts';

import { useProviderSettings } from './use-provider-settings';

export function useAiSettings() {
  const status = useQuery(orpc.auth.status.queryOptions({ input: {} }));
  const providers = useQuery(orpc.auth.providers.queryOptions({ input: {} }));
  const settings = useQuery(orpc.settings.llmSettings.queryOptions({ input: {} }));
  const catalogQuery = useQuery(orpc.settings.modelCatalog.queryOptions({ input: {} }));
  const catalog = catalogQuery.data;
  const data = configurationData(status.data, providers.data, settings.data);
  const signIn = useSignIn();
  const { start, finish, cancel, attempt } = signIn;
  const signOut = useMutation(orpc.auth.signOut.mutationOptions());
  const models = useProviderSettings(data);
  const queries = [status, providers, settings];
  const mutations = [start, finish, cancel, signOut];

  return {
    data,
    catalog: catalog?.models,
    catalogError: catalogQuery.isError,
    retryCatalog: () => void catalogQuery.refetch(),
    suggestions: catalog?.suggestions,
    recommendations: catalog?.recommendations,
    signInUnsupported: unsupported(start.error) || unsupported(signIn.startError),
    loading: queries.some((query) => query.isPending),
    pending: [
      start.isPending,
      attempt !== undefined && finish.isPending,
      cancel.isPending,
      signOut.isPending,
      models.pending
    ].some(Boolean),
    error:
      queries.some((query) => query.isError) ||
      mutations.some((mutation) => mutation.isError) ||
      models.error ||
      signIn.browserError,
    cancelling: cancel.isPending,
    attempt,
    popupBlocked: signIn.popupBlocked,
    retry: () => {
      mutations.forEach((mutation) => mutation.reset());
      models.retry();
      signIn.clearBrowserError();
      queries.forEach((query) => query.refetch());
    },
    start: signIn.begin,
    cancel: signIn.cancelAttempt,
    signOut: () => {
      void signOut.mutateAsync({}).catch(() => {});
    },
    credentialProvider: models.credentialProvider,
    selectCredentialProvider: models.selectCredentialProvider,
    setSetup: models.setSetup,
    saveApiKey: models.saveApiKey
  };
}

function useSignIn() {
  const [attempt, setAttempt] = useState<SignInAttempt>();
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [startError, setStartError] = useState<unknown>();
  const [browserError, setBrowserError] = useState(false);
  const browser = useRef<SignInBrowser | undefined>(undefined);
  const owned = useRef<SignInAttempt | undefined>(undefined);
  const mounted = useRef(true);
  const start = useMutation(orpc.auth.startSignIn.mutationOptions());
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

  async function completeSignIn(value: SignInAttempt) {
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
      if (owned.current === value) {
        owned.current = undefined;

        if (mounted.current) setAttempt(undefined);

        closeBrowser();
      }
    }
  }

  function begin() {
    finish.reset();
    cancel.reset();
    setBrowserError(false);
    setStartError(undefined);
    browser.current = prepareSignInBrowser();
    setPopupBlocked(false);
    let options: ReturnType<typeof signInOptions>;

    try {
      options = signInOptions();
    } catch (error) {
      setStartError(error);
      closeBrowser();

      return;
    }

    void start
      .mutateAsync(options)
      .then(completeSignIn)
      .catch(() => {
        owned.current = undefined;
        closeBrowser();
      });
  }

  function cancelAttempt() {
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

  return {
    start,
    finish,
    cancel,
    attempt,
    popupBlocked,
    startError,
    browserError,
    clearBrowserError: () => setBrowserError(false),
    begin,
    cancelAttempt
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
