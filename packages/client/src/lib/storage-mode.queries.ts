import { useMutation, useQuery } from '@tanstack/react-query';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { hostCapabilities, requestPersistentStorage } from '#client/lib/host.ts';

/** The saved library location; only builds that keep the library in the browser read it. */
export function useStorageMode() {
  return useQuery(
    orpc.settings.storageSettings.queryOptions({
      input: {},
      enabled: hostCapabilities().storageChoice
    })
  );
}

/** Automatic uploading in the running library: waiting, sending, paused or failed. */
export function useTursoSync() {
  return useQuery(
    orpc.settings.tursoSync.queryOptions({ input: {}, enabled: hostCapabilities().storageChoice })
  );
}

function tursoFailure(error: unknown) {
  const { kind } = toStudyError(error);

  if (kind === 'invalid_input') return 'StorageTursoInvalid' as const;

  return kind === 'auth' ? ('StorageTursoRejected' as const) : ('StorageTursoUnreachable' as const);
}

/** First-run library location: asked once in the browser build, settled everywhere else. */
export function useStorageChoice() {
  const enabled = hostCapabilities().storageChoice;
  const storage = useStorageMode();
  const save = useMutation(orpc.settings.saveStorageSettings.mutationOptions());
  const connect = useMutation(orpc.settings.connectTurso.mutationOptions());
  const mode = save.isSuccess ? 'local' : connect.isSuccess ? 'turso' : storage.data?.mode;

  return {
    ask: enabled && mode === null,
    chosen: !enabled || Boolean(mode),
    pending: save.isPending || connect.isPending,
    localFailed: save.isError,
    tursoFailure: connect.isError ? tursoFailure(connect.error) : undefined,
    chooseLocal: () => {
      requestPersistentStorage();
      save.mutate({ mode: 'local' });
    },
    connectTurso: (input: { url: string; token: string }) => {
      requestPersistentStorage();
      connect.mutate(input);
    }
  };
}

export type StorageChoiceModel = ReturnType<typeof useStorageChoice>;

function uploadFailure(error: unknown) {
  const { kind, reason } = toStudyError(error);

  if (reason === 'turso.upload_conflict') return 'conflict' as const;

  return kind === 'auth'
    ? ('StorageTursoUploadRejected' as const)
    : ('StorageTursoUploadFailed' as const);
}

/** Manual upload of the whole library; replacing an unseen upload waits for confirmation. */
export function useTursoUpload() {
  const upload = useMutation(orpc.settings.uploadToTurso.mutationOptions());
  const failure = upload.isError ? uploadFailure(upload.error) : undefined;

  return {
    pending: upload.isPending,
    uploaded: upload.data,
    conflict: failure === 'conflict',
    failure: failure === 'conflict' ? undefined : failure,
    upload: (overwrite = false) => upload.mutate(overwrite ? { overwrite } : {}),
    dismiss: () => upload.reset()
  };
}

export type TursoUploadModel = ReturnType<typeof useTursoUpload>;

function downloadFailure(error: unknown) {
  const { kind } = toStudyError(error);

  if (kind === 'not_found') return 'StorageTursoDownloadEmpty' as const;

  return kind === 'auth'
    ? ('StorageTursoDownloadRejected' as const)
    : ('StorageTursoDownloadFailed' as const);
}

/** Manual download that stages the connected database's library to replace this one. */
export function useTursoDownload() {
  const download = useMutation(orpc.settings.downloadFromTurso.mutationOptions());

  return {
    // A staged library stays pending until the reload that swaps it in.
    pending: download.isPending || download.isSuccess,
    failure: download.isError ? downloadFailure(download.error) : undefined,
    download: () => download.mutateAsync({})
  };
}

export type TursoDownloadModel = ReturnType<typeof useTursoDownload>;
