import { projectIdSchema } from '@study/server/api';
import type { IntegrationImport, IntegrationProvider } from '@study/server/api';
import type { FolderFile } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useNativeAction } from '#client/lib/native-task.ts';
import { routeId } from '#client/lib/navigation/route-contract.ts';

import { fileExport, folderExport } from './files';

/** One app's page, one import's page, or neither for the catalogue. */
type Opened = { app: string } | { run: IntegrationImport };

export type ChosenExport = File | Promise<FolderFile[]>;

const readExport = async (chosen: ChosenExport) =>
  chosen instanceof File ? fileExport(chosen) : folderExport(await chosen);

export function useIntegrations() {
  const imports = useQuery(orpc.integrations.imports.queryOptions({ input: { limit: 100 } }));
  const providers = useQuery(orpc.integrations.providers.queryOptions({ input: {} }));
  const projectPage = useQuery(subjectListOptions());
  const projects = { ...projectPage, data: projectPage.data?.items };
  const [opened, setOpened] = useState<Opened>();
  const [project, setProject] = useState('none');
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const previewRequest = useMutation(orpc.integrations.previewImport.mutationOptions());
  const files = useNativeAction(readExport);
  const { action, act } = useImportActions(project, excluded);
  const preview = {
    isPending: previewRequest.isPending || files.isPending,
    isError: previewRequest.isError || files.isError
  };

  function open(next: Opened | undefined) {
    previewRequest.reset();
    files.reset();
    action.reset();
    setProject('none');
    setExcluded(new Set());
    setOpened(next);
  }

  return {
    imports,
    providers,
    projects,
    ...openedPage(opened, providers.data, imports.data),
    openApp: (app: string) => open({ app }),
    openRun: (run: IntegrationImport) => open({ run }),
    close: () => open(undefined),
    project,
    setProject,
    excluded,
    setExcluded,
    preview,
    action,
    act,
    /** An empty name leaves the export's own. */
    previewExport: async (providerId: string, sourceName: string, chosen: ChosenExport) => {
      try {
        const { name, files: content } = await files.mutateAsync(chosen);
        const run = await previewRequest.mutateAsync({
          files: content,
          providerId,
          sourceKey: sourceName.trim() || name
        });

        // Reading takes a while, and whoever has moved on meanwhile stays where they are.
        setOpened((current) =>
          current && 'app' in current && current.app === providerId ? { run } : current
        );
      } catch {
        // The failed request reports itself through `preview`.
      }
    },
    busy: preview.isPending || action.isPending
  };
}

/** What the opened page shows, as last read from the server. */
function openedPage(
  opened: Opened | undefined,
  providers: readonly IntegrationProvider[] = [],
  imports: readonly IntegrationImport[] = []
): { app?: IntegrationProvider; run?: IntegrationImport } {
  if (!opened) return {};

  if ('app' in opened) return { app: providers.find(({ id }) => id === opened.app) };

  return { run: imports.find(({ id }) => id === opened.run.id) ?? opened.run };
}

function useImportActions(project: string, excluded: ReadonlySet<string>) {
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

  function act({ id }: IntegrationImport, operation: 'start' | 'cancel' | 'retry') {
    if (operation === 'cancel') cancel.mutate({ id });
    else if (operation === 'retry') retry.mutate({ id });
    else
      start.mutate({
        id,
        excludedKeys: [...excluded],
        projectId: project === 'none' ? undefined : routeId(projectIdSchema, project)
      });
  }

  return { action, act };
}
