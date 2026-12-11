import { projectIdSchema } from '@study/server/api';
import type { IntegrationImport, IntegrationImportId } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useNativeAction } from '#client/lib/native-task.ts';
import { routeId } from '#client/lib/navigation/route-contract.ts';

import { vaultFiles } from './files';

type ImportId = IntegrationImportId;

export function useIntegrations() {
  const imports = useQuery(orpc.integrations.imports.queryOptions({ input: { limit: 100 } }));
  const providers = useQuery(orpc.integrations.providers.queryOptions({ input: {} }));
  const projectPage = useQuery(subjectListOptions());
  const projects = { ...projectPage, data: projectPage.data?.items };
  const [providerId, setProviderId] = useState('obsidian');
  const [selected, setSelected] = useState<ImportId>();
  const [project, setProject] = useState('none');
  const [excluded, setExcluded] = useState<readonly string[]>([]);
  const [sourceKey, setSourceKey] = useState('');
  const previewRequest = useMutation(orpc.integrations.previewImport.mutationOptions());
  const { action, act } = useImportActions(project, excluded, setSelected);
  const files = useNativeAction(vaultFiles);
  const preview = {
    ...previewRequest,
    isPending: previewRequest.isPending || files.isPending,
    isError: previewRequest.isError || files.isError
  };
  const current = imports.data?.find((item) => item.id === selected);

  return {
    imports,
    providers,
    projects,
    providerId,
    setProviderId: (value: string) => {
      setProviderId(value);
      setSelected(undefined);
    },
    sourceKey,
    setSourceKey: (value: string) => {
      setSourceKey(value);
      setSelected(undefined);
    },
    project,
    setProject,
    excluded,
    setExcluded,
    current,
    setSelected,
    preview,
    action,
    previewFiles: (input: readonly File[]) => {
      void files
        .mutateAsync(input)
        .then((vault) =>
          previewRequest.mutateAsync({
            ...vault,
            sourceKey: sourceKey.trim() || vault.sourceKey,
            providerId
          })
        )
        .then((state) => {
          setExcluded([]);
          setSelected(state.id);
        })
        .catch(() => {});
    },
    act,
    busy: preview.isPending || action.isPending
  };
}

function useImportActions(
  project: string,
  excluded: readonly string[],
  setSelected: (id: ImportId) => void
) {
  const start = useMutation(orpc.integrations.startImport.mutationOptions());
  const cancel = useMutation(orpc.integrations.cancelImport.mutationOptions());
  const retry = useMutation(orpc.integrations.retryImport.mutationOptions());
  const action = {
    isPending: start.isPending || cancel.isPending || retry.isPending,
    isError: start.isError || cancel.isError || retry.isError,
    reset: () => {
      start.reset();
      cancel.reset();
      retry.reset();
    }
  };

  function act(state: IntegrationImport, operation: 'start' | 'cancel' | 'retry') {
    const run =
      operation === 'cancel'
        ? cancel.mutateAsync({ id: state.id })
        : operation === 'retry'
          ? retry.mutateAsync({ id: state.id })
          : start.mutateAsync({
              id: state.id,
              excludedKeys: [...excluded],
              projectId: project === 'none' ? undefined : routeId(projectIdSchema, project)
            });

    void run.then((value) => setSelected(value.id)).catch(() => {});
  }

  return { action, act };
}
