import {
  StudyError,
  sourceIdSchema,
  contentSnapshotIdSchema,
  executionIdSchema
} from '@study/contracts';
import type { Execution } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { useLayoutEffect } from 'react';

import type { StudyClient } from '#client/lib/api/testing.tsx';

import { authoredPage } from '../document-editing/test-support';
import { importedSource, materialRpc, mountLibraryRoute } from '../material-library/test/support';
import { useSourceProcessingExecution, useSourceCopy } from './source-panel.queries';
import { SourcePdfPreview } from './source-pdf-preview';

const source = sourceIdSchema.parse(7n);

test.unit.stable(
  'shows loading, a missing PDF original and a recoverable original read error',
  async ({ act, expect, render, rpcHandlersTransport, screen, userEvent, vi }) => {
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
  }
);

function createRpc({ vi }: Pick<test.unit.Context, 'vi'>) {
  return {
    copy: vi.fn<StudyClient['pages.copySource']>(),
    processing: vi.fn<StudyClient['sources.sourceProcessing']>(),
    executions: vi.fn<StudyClient['workflows.executions']>()
  };
}

let rpc: ReturnType<typeof createRpc>;

test.unit.afterEach(({ cleanup, vi }) => {
  cleanup();
  vi.resetAllMocks();
});

test.unit.beforeEach(({ vi }) => {
  rpc = createRpc({ vi });
});

function execution(overrides: Partial<Execution> = {}): Execution {
  return {
    id: executionIdSchema.parse('ingestion'),
    workflow: 'source-ingestion/v1',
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

test.unit.stable(
  'keeps an uncertain exact copy request across caller remount and newer source extraction',
  async ({ rpcHandlersTransport, render, act, expect, waitFor }) => {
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
  }
);

test.unit.stable(
  'live processing follows the current request and never presents an unrelated workflow outcome',
  async ({ rpcHandlersTransport, renderHook, waitFor, expect, act }) => {
    const harness = rpcHandlersTransport({
      'sources.sourceProcessing': rpc.processing,
      'workflows.executions': rpc.executions
    });

    rpc.processing.mockReturnValue(processing('request-1'));
    rpc.executions.mockResolvedValue({
      items: [execution({ workflow: 'conversation-attachment-wake/v1' })],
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
  }
);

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
              ? catalogs.english.NoteWaitAuth
              : reason === 'config'
                ? catalogs.english.NoteWaitConfig
                : catalogs.english.NoteWaitModel
        }
      ] as const
  )
] as const;

test.unit.stable.for(failureScenarios)(
  'renders canonical failure and configuration waits for %s, then recovers to extracted content',
  async ([_scenarioName, scenario], { expect, screen, act, vi, render, rpcHandlersTransport }) => {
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
    const wrapped: any = {}; for (const k of Object.keys(client)) { const f = (client as any)[k]; wrapped[k] = (...a: any[]) => { process.stderr.write('CALL ' + k + '\n'); return f(...a); }; }
    const view = mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/sources/7', wrapped);

    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText(copy.NotePending)).toBeNull();

    if ('configurationWaitReason' in overrides)
      expect(screen.getByRole('link', { name: copy.Settings })).toHaveAttribute(
        'href',
        '/settings'
      );

    await new Promise((r) => setTimeout(r, 50)); process.stderr.write('T0\n');
    rpc.processing.mockReturnValue(processing(null));
    await new Promise((r) => setTimeout(r, 50)); process.stderr.write('T1\n');
    await view.notify(); process.stderr.write('NOTIFIED\n');
    process.stderr.write('M1 ' + document.body.innerHTML.length + ' ' + document.body.textContent + '\n');
    process.stderr.write('F ' + String(setTimeout).slice(0, 80) + ' | ' + (setTimeout === window.setTimeout) + '\n');
    { const t0 = Date.now(); const iv = setInterval(() => process.stderr.write('TICK ' + (Date.now() - t0) + '\n'), 20); setTimeout(() => clearInterval(iv), 1500); }
    setTimeout(() => process.stderr.write('G fired\n'), 10);
    window.setTimeout(() => process.stderr.write('H fired\n'), 10);
    await new Promise((r) => setImmediate(r)); process.stderr.write('I immediate\n');
    await new Promise((r) => setTimeout(r, 30)); process.stderr.write('J\n');
    await new Promise((r) => setTimeout(r, 50)); process.stderr.write('J2\n');
    await new Promise((r) => setTimeout(r, 50));
    process.stderr.write('M1b ' + document.body.textContent?.slice(0, 600) + '\n');
    const el = await screen.findByText(copy.MaterialExtractionIdle);
    process.stderr.write('M2\n');
    expect(el).toBeInTheDocument();
    process.stderr.write('M3\n');
    expect(screen.queryByText(label)).toBeNull();
    process.stderr.write('M4\n');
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
