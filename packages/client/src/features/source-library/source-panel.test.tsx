import { catalogs } from '@study/localization';
import {
  StudyError,
  sourceIdSchema,
  contentSnapshotIdSchema,
  executionIdSchema
} from '@study/server/api';
import type { Execution } from '@study/server/api';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useLayoutEffect } from 'react';
import { vi } from 'vite-plus/test';

import { closeAiSettings, useAiSettingsOpen } from '#client/lib/ai-settings-dialog.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import { authoredPage } from '../document-editing/test-support';
import { importedSource, materialRpc, mountLibraryRoute } from '../material-library/test/support';
import { useSourceProcessingExecution, useSourceCopy } from './source-panel.queries';
import { SourcePdfPreview } from './source-pdf-preview';

const source = sourceIdSchema.parse(7n);

test('shows loading, a missing PDF original and a recoverable original read error', async ({
  expect
}) => {
  const copy = catalogs.english;
  let failRead!: (error: StudyError) => void;
  const read = new Promise<never>((_, reject) => {
    failRead = reject;
  });
  const sourceExport = vi
    .fn<StudyClient['sources.sourceExport']>()
    .mockReturnValueOnce(read)
    .mockRejectedValue(new StudyError('transient', 'Original read interrupted'));
  const harness = rpcHandlersTransport({ 'sources.sourceExport': sourceExport });

  render(
    <harness.wrapper>
      <SourcePdfPreview sourceId={source} />
    </harness.wrapper>
  );
  expect(await screen.findByRole('status')).toHaveTextContent(copy.PdfLoading);
  await act(async () => failRead(new StudyError('not_found', 'Original missing')));
  expect(await screen.findByRole('alert', { name: copy.PdfMissing })).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole('button', { name: copy.Retry }));
  expect(await screen.findByRole('alert', { name: copy.PdfFileReadFailed })).toBeInTheDocument();
});

function createRpc({ vi }: Pick<ClientTestContext, 'vi'>) {
  return {
    copy: vi.fn<StudyClient['pages.copySource']>(),
    processing: vi.fn<StudyClient['sources.sourceProcessing']>(),
    executions: vi.fn<StudyClient['workflows.executions']>()
  };
}

let rpc: ReturnType<typeof createRpc>;

test.afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test.beforeEach(() => {
  rpc = createRpc({ vi });
});

function execution(overrides: Partial<Execution> = {}): Execution {
  return {
    id: executionIdSchema.parse('ingestion'),
    workflow: 'sources.ingestion',
    correlationId: 'request-1',
    status: 'completed',
    outcome: 'failure',
    failureKind: 'unsupported',
    configurationWaitReason: null,
    canCancel: false,
    createdAtMs: 10n,
    updatedAtMs: 11n,
    ...overrides
  };
}

function processing(requestId: string | null) {
  return Promise.resolve({
    sourceId: source,
    revision: 1,
    requestId,
    documentId: null,
    publishedRequestId: null,
    requestedAtMs: requestId ? 1 : null
  });
}

test('keeps an uncertain exact copy request across caller remount and newer source extraction', async ({
  expect
}) => {
  const harness = rpcHandlersTransport({ 'pages.copySource': rpc.copy });
  let current: ReturnType<typeof useSourceCopy> | undefined;

  function Probe() {
    const state = useSourceCopy(source);

    useLayoutEffect(() => {
      current = state;
    });

    return null;
  }

  function state() {
    if (!current) throw new Error('Copy view not mounted');

    return current;
  }

  const exact = {
    name: 'Original extraction',
    revision: 1n,
    snapshotId: contentSnapshotIdSchema.parse(11n)
  };

  rpc.copy
    .mockRejectedValueOnce(new StudyError('transient', 'Lost copy response'))
    .mockResolvedValueOnce(authoredPage(20n));
  const view = render(
    <harness.wrapper>
      <Probe />
    </harness.wrapper>
  );

  await act(() => state().copy(exact));
  const attempt = rpc.copy.mock.calls[0]?.[0];

  expect(attempt).toMatchObject({
    sourceId: source,
    revision: 1n,
    snapshotId: 11n
  });
  expect(attempt?.noteId).toBeUndefined();
  act(() => state().acknowledge());
  view.rerender(<harness.wrapper>{null}</harness.wrapper>);
  view.rerender(
    <harness.wrapper>
      <Probe />
    </harness.wrapper>
  );
  await act(() =>
    state().copy({
      name: 'Replacement',
      revision: 2n,
      snapshotId: contentSnapshotIdSchema.parse(12n)
    })
  );
  expect(rpc.copy.mock.calls[1]?.[0]).toEqual(attempt);
  await waitFor(() => expect(state().page?.id).toBe(20n));
  await act(() => state().copy(exact));
  expect(rpc.copy).toHaveBeenCalledTimes(2);
  act(() => state().acknowledge());
  rpc.copy.mockResolvedValueOnce(authoredPage(21n));
  await act(() =>
    state().copy({
      name: 'Replacement',
      revision: 2n,
      snapshotId: contentSnapshotIdSchema.parse(12n)
    })
  );
  expect(rpc.copy.mock.calls[2]?.[0]).toMatchObject({ revision: 2n, snapshotId: 12n });
  expect(rpc.copy.mock.calls[2]?.[0].createKey).not.toBe(attempt?.createKey);
});

test('live processing follows the current request and never presents an unrelated workflow outcome', async ({
  expect
}) => {
  const harness = rpcHandlersTransport({
    'sources.sourceProcessing': rpc.processing,
    'workflows.executions': rpc.executions
  });

  rpc.processing.mockReturnValue(processing('request-1'));
  rpc.executions.mockResolvedValue({
    items: [execution({ workflow: 'notes.question' })],
    next: null
  });
  const view = renderHook(() => useSourceProcessingExecution(source), {
    wrapper: harness.wrapper
  });

  await waitFor(() => expect(rpc.executions).toHaveBeenCalled());
  expect(view.result.current.data).toBeUndefined();
  rpc.executions.mockResolvedValue({ items: [execution()], next: null });
  await act(() => harness.notify());
  await waitFor(() => expect(view.result.current.data?.failureKind).toBe('unsupported'));
  rpc.processing.mockReturnValue(processing('request-2'));
  await act(() => harness.notify());
  await waitFor(() => expect(view.result.current.processing?.requestId).toBe('request-2'));
  expect(view.result.current.data).toBeUndefined();
});

const failureScenarios = [
  [
    'unsupported',
    {
      overrides: { failureKind: 'unsupported' },
      label: catalogs.english.SourceExtractionUnsupported
    }
  ],
  [
    'internal',
    { overrides: { failureKind: 'internal' }, label: catalogs.english.SourceExtractionFailed }
  ],
  [
    'cancelled',
    {
      overrides: { status: 'cancelled', failureKind: 'cancelled' },
      label: catalogs.english.MaterialExtractionCancelled
    }
  ],
  ...(['auth', 'config', 'model_unavailable'] as const).map(
    (reason) =>
      [
        `${reason}-wait`,
        {
          overrides: {
            status: 'suspended',
            outcome: null,
            failureKind: null,
            configurationWaitReason: reason
          },
          label:
            reason === 'auth'
              ? catalogs.english.MaterialExtractionWaitAuth
              : reason === 'config'
                ? catalogs.english.MaterialExtractionWaitConfig
                : catalogs.english.MaterialExtractionWaitModel
        }
      ] as const
  )
] as const;

const visionCapability = {
  kind: 'image' as const,
  recognized: true,
  status: 'unavailable' as const,
  path: 'vision' as const,
  reason: 'provider_unverified' as const,
  provider: { authentication: 'signed_out' as const, capability: 'unverified' as const }
};

test.for(failureScenarios)(
  'renders canonical failure and configuration waits for %s, then recovers to extracted content',
  async ([_scenarioName, scenario], { expect }) => {
    const copy = catalogs.english;
    const { overrides, label } = scenario;
    const client = {
      ...materialRpc({ vi }),
      'sources.importCapability': () =>
        Promise.resolve({
          kind: 'text' as const,
          recognized: true,
          status: 'supported' as const,
          path: 'text' as const,
          reason: 'local_decoder' as const,
          provider: { authentication: 'signed_out' as const, capability: 'unverified' as const }
        }),
      'sources.sourceProcessing': rpc.processing,
      'workflows.executions': rpc.executions
    };

    rpc.processing.mockReturnValue(processing('request-1'));
    rpc.executions.mockResolvedValue({ items: [execution(overrides)], next: null });
    client['sources.currentExtraction'].mockResolvedValue(null);
    const view = mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/sources/7', client);

    expect(await screen.findAllByText(label)).not.toHaveLength(0);
    expect(screen.queryByText(copy.NotePending)).toBeNull();
    expect(screen.queryByRole('link', { name: copy.Settings })).toBeNull();

    if ('configurationWaitReason' in overrides) {
      await userEvent.click(screen.getByRole('button', { name: copy.AiReadinessOpenSettings }));
      expect(renderHook(useAiSettingsOpen).result.current).toBe(true);
      act(closeAiSettings);
    }

    rpc.processing.mockReturnValue(processing(null));
    await act(async () => {
      await view.notify();
    });
    expect(await screen.findByText(copy.MaterialExtractionIdle)).toBeInTheDocument();
    expect(screen.queryAllByText(label)).toHaveLength(0);
    client['sources.currentExtraction'].mockReturnValue(
      client['sources.extraction']({
        sourceId: importedSource.id,
        revision: 1n,
        snapshotId: contentSnapshotIdSchema.parse(101n)
      })
    );
    await act(async () => {
      await view.notify();
    });
    expect(await screen.findByText('Historical extraction')).toBeInTheDocument();
    expect(screen.queryByText(copy.NotePending)).toBeNull();
  }
);

for (const { kind, message, buttons } of [
  {
    kind: 'unsupported',
    message: 'SourceExtractionModelRejected',
    buttons: ['AiReadinessOpenSettings', 'UploadedMaterialsRetry']
  },
  {
    kind: 'auth',
    message: 'AiFailureAuth',
    buttons: ['AiReadinessOpenSettings', 'UploadedMaterialsRetry']
  },
  {
    kind: 'rate_limited',
    message: 'AiFailureRateLimited',
    buttons: ['UploadedMaterialsRetry', 'AiReadinessOpenSettings']
  },
  { kind: 'transient', message: 'AiFailureTransient', buttons: ['UploadedMaterialsRetry'] },
  { kind: 'internal', message: 'MaterialExtractionFailedBody', buttons: ['UploadedMaterialsRetry'] }
] as const)
  test(`explains a ${kind} failure of the model that reads a scan`, async ({ expect }) => {
    const copy = catalogs.english;
    const client = {
      ...materialRpc({ vi }),
      'sources.importCapability': () => Promise.resolve(visionCapability),
      'sources.sourceProcessing': rpc.processing,
      'workflows.executions': rpc.executions
    };

    rpc.processing.mockReturnValue(processing('request-1'));
    rpc.executions.mockResolvedValue({ items: [execution({ failureKind: kind })], next: null });
    client['sources.currentExtraction'].mockResolvedValue(null);
    mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/sources/7?fromUploads=1', client);

    const notice = within(
      await screen.findByRole('alert', { name: copy.MaterialExtractionFailedTitle })
    );

    expect(notice.getByText(copy[message])).toBeInTheDocument();
    expect(notice.getAllByRole('button').map((button) => button.textContent)).toEqual(
      buttons.map((button) => copy[button])
    );
    expect(screen.queryByText(copy.SourceExtractionUnsupported)).toBeNull();
  });

test('explains a paused or failed extraction above the material and in its sidebar item', async ({
  expect
}) => {
  const copy = catalogs.english;
  const client = {
    ...materialRpc({ vi }),
    'sources.importCapability': () => Promise.resolve(visionCapability),
    'sources.sourceProcessing': rpc.processing,
    'workflows.executions': rpc.executions
  };

  rpc.processing.mockReturnValue(processing('request-1'));
  rpc.executions.mockResolvedValue({
    items: [
      execution({
        status: 'suspended',
        outcome: null,
        failureKind: null,
        configurationWaitReason: 'config'
      })
    ],
    next: null
  });
  client['sources.list'].mockResolvedValue({ items: [importedSource], next: null });
  client['sources.currentExtraction'].mockResolvedValue(null);
  const view = mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/sources/7?fromUploads=1',
    client
  );
  const item = within(
    await screen.findByRole('navigation', { name: copy.UploadedMaterials })
  ).getByRole('link', { name: importedSource.name });

  await waitFor(() =>
    expect(item).toHaveAccessibleDescription(
      expect.stringContaining(copy.MaterialExtractionWaitConfig)
    )
  );
  expect(item).toHaveTextContent(copy.SidebarAiSettings);
  // The short label of the same button is hidden by a container query the test page lacks.
  expect(
    screen.getByRole('button', { name: new RegExp(copy.AiReadinessOpenSettings) })
  ).toBeEnabled();
  expect(screen.queryByRole('alert')).toBeNull();

  rpc.executions.mockResolvedValue({ items: [execution()], next: null });
  await act(async () => {
    await view.notify();
  });
  await waitFor(() =>
    expect(item).toHaveAccessibleDescription(
      expect.stringContaining(copy.SourceExtractionModelRejected)
    )
  );
  expect(item).toHaveTextContent(copy.UploadedMaterialsFailed);
});
