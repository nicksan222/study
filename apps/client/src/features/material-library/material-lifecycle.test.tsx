import {
  StudyError,
  materialDeletionSchema,
  historyPreviewSchema,
  historyPruneSchema
} from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { toastManager } from '@study/ui';

import type * as Testing from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';

import { materialId, versionId } from './identity';
import type * as Subject from './material-lifecycle';
import type * as Support from './test/support';

let MaterialLifecycle: typeof Subject.MaterialLifecycle;

let support: typeof Support;

let rpcHandlersTransport: typeof Testing.rpcHandlersTransport;

// Lifecycle intents live in module state, so each case loads fresh modules.
test.unit.beforeEach(async ({ mock: _scope }) => {
  ({ MaterialLifecycle } = await import('./material-lifecycle'));
  support = await import('./test/support');
  ({ rpcHandlersTransport } = await import('#client/lib/api/testing.tsx'));
});

function prunePreview() {
  return historyPreviewSchema.parse({
    materialId: 41n,
    policy: { keepLatest: 10 },
    token: 'a'.repeat(64),
    candidateIds: [101n],
    hasMore: true,
    protected: [],
    references: [],
    privateRequestIds: [],
    retainedMessageCitationCount: 0,
    sourceRevisions: [],
    removedBodyBytes: 0n,
    byteSemantics: 'learning_body_columns',
    missingEvidence: 'exact_pruned_versions',
    retainedCopies: 'other_versions_and_published_messages'
  });
}

test.unit.stable(
  'recovers failed durable deletion on a fresh reader whose content is already fenced',
  async ({ userEvent, screen, within, expect, vi, render, rpcHandlersTransport, waitFor }) => {
    const rpc = support.materialRpc({ vi });
    const operation = materialDeletionSchema.parse({
      materialId: 41n,
      operationId: 'delete-41',
      materialIds: [41n],
      status: 'failed',
      phase: 'retired',
      attempt: 1,
      errorKind: 'transient',
      completedAt: null
    });

    rpc['materials.get'].mockRejectedValue(new StudyError('not_found', 'Retired'));
    rpc['materials.deletion'].mockReturnValue(Promise.resolve(operation));
    rpc['materials.retryDeletion'].mockImplementation(async () => {
      const pending = { ...operation, status: 'pending' as const, attempt: 2, errorKind: null };

      rpc['materials.deletion'].mockReturnValue(Promise.resolve(pending));

      return pending;
    });
    const { router } = support.mountLibraryRoute(
      { render, rpcHandlersTransport, vi },
      '/materials/41',
      rpc
    );

    await support.locationIs({ waitFor }, router, '/materials/41');
    const user = userEvent.setup();
    const recovery = await screen.findByRole('region', { name: catalogs.english.PageDelete });

    await within(recovery).findByText(catalogs.english.PageCleanupFailed);
    await user.click(
      within(recovery).getByRole('button', { name: catalogs.english.PageRetryCleanup })
    );
    console.error('DBG retry', rpc['materials.retryDeletion'].mock.calls.length, rpc['materials.deletion'].mock.calls.length);
    await new Promise((r) => setTimeout(r, 500));
    console.error('DBG after', rpc['materials.deletion'].mock.calls.length, recovery.textContent);
    await within(recovery).findByText(catalogs.english.PageCleanupPending);
    expect(rpc['materials.retryDeletion']).toHaveBeenCalledExactlyOnceWith({
      materialId: materialId('41')
    });
    expect(rpc['materials.version']).not.toHaveBeenCalled();
    rpc['materials.deletion'].mockReturnValue(
      Promise.resolve({ ...operation, status: 'completed', phase: 'completed', completedAt: 2n })
    );
    await user.click(
      within(recovery).getByRole('button', { name: catalogs.english.LibraryRefresh })
    );
    await within(recovery).findByText(catalogs.english.PageCleanupCompleted);
  }
);

test.unit.stable(
  'replays a lost prune acceptance after remount, retains its receipt, and starts a fresh next batch',
  async ({ vi, userEvent, screen, within, expect, act, render }) => {
    const preview = prunePreview();
    const rpc = {
      'materials.previewHistoryPrune': vi
        .fn<StudyClient['materials.previewHistoryPrune']>()
        .mockReturnValue(Promise.resolve(preview)),
      'materials.requestHistoryPrune': vi
        .fn<StudyClient['materials.requestHistoryPrune']>()
        .mockRejectedValueOnce(new StudyError('internal', 'Response lost'))
    };

    // Subsequent requests emulate the durable server receipt, including replay of the same input.
    rpc['materials.requestHistoryPrune'].mockImplementation(
      ({ operationId, materialId, policy, candidateIds }) =>
        Promise.resolve(
          historyPruneSchema.parse({
            operationId,
            materialId,
            policy,
            candidateIds,
            status: 'completed',
            attempt: 1,
            errorKind: null,
            completedAt: 2n
          })
        )
    );

    const harness = rpcHandlersTransport(rpc);
    const mount = ({ render }: Pick<test.unit.Context, 'render'>) =>
      render(
        <harness.wrapper>
          <MaterialLifecycle id={materialId('41')} />
        </harness.wrapper>
      );
    const view = mount({ render });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: catalogs.english.PagePrune }));
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePreview }));
    {
      await user.click(
        await screen.findByRole('button', { name: catalogs.english.PageConfirmPrune })
      );
      const confirmation = await screen.findByRole('alertdialog');
      const confirm = within(confirmation).getByRole('button', {
        name: catalogs.english.PageConfirmPrune
      });

      expect(confirm).toBeDisabled();
      await user.type(
        within(confirmation).getByRole('textbox'),
        catalogs.english.DeleteConfirmationWord
      );
      await user.click(confirm);
    }
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: catalogs.english.PagePruneNext })).toBeNull();
    const first = rpc['materials.requestHistoryPrune'].mock.calls[0]![0];

    view.rerender(<harness.wrapper>{null}</harness.wrapper>);
    view.rerender(
      <harness.wrapper>
        <MaterialLifecycle id={materialId('41')} />
      </harness.wrapper>
    );
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePrune }));
    expect(screen.queryByRole('button', { name: catalogs.english.PagePreview })).toBeNull();
    await user.click(screen.getByRole('button', { name: catalogs.english.PageRetryCleanup }));
    await screen.findByText(catalogs.english.PageCleanupCompleted);
    expect(rpc['materials.requestHistoryPrune'].mock.calls[1]![0]).toEqual(first);
    view.rerender(<harness.wrapper>{null}</harness.wrapper>);
    view.rerender(
      <harness.wrapper>
        <MaterialLifecycle id={materialId('41')} />
      </harness.wrapper>
    );
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePrune }));
    await screen.findByText(catalogs.english.PageCleanupCompleted);
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePruneNext }));
    expect(screen.queryByText(catalogs.english.PageCleanupCompleted)).toBeNull();
    expect(screen.queryByRole('button', { name: catalogs.english.PageConfirmPrune })).toBeNull();
    rpc['materials.previewHistoryPrune'].mockReturnValue(
      Promise.resolve({
        ...preview,
        token: 'b'.repeat(64),
        candidateIds: [versionId('100')],
        hasMore: false
      })
    );
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePreview }));
    {
      await user.click(
        await screen.findByRole('button', { name: catalogs.english.PageConfirmPrune })
      );
      const confirmation = await screen.findByRole('alertdialog');
      const confirm = within(confirmation).getByRole('button', {
        name: catalogs.english.PageConfirmPrune
      });

      expect(confirm).toBeDisabled();
      await user.type(
        within(confirmation).getByRole('textbox'),
        catalogs.english.DeleteConfirmationWord
      );
      await user.click(confirm);
    }
    await screen.findByText(catalogs.english.PageCleanupCompleted);
    const next = rpc['materials.requestHistoryPrune'].mock.calls[2]![0];

    expect(next.operationId).not.toBe(first.operationId);
    expect(next.token).toBe('b'.repeat(64));
    expect(next.candidateIds).toEqual([versionId('100')]);
    await act(async () => {});
  }
);

test.unit.stable(
  'keeps a failed prune receipt in review and never announces it as queued or successful',
  async ({ vi, render, userEvent, screen, within, expect }) => {
    const preview = prunePreview();
    const failed = historyPruneSchema.parse({
      operationId: 'failed-prune',
      materialId: preview.materialId,
      policy: preview.policy,
      candidateIds: preview.candidateIds,
      status: 'failed',
      attempt: 1,
      errorKind: 'transient',
      completedAt: null
    });
    const rpc = {
      'materials.previewHistoryPrune': vi
        .fn<StudyClient['materials.previewHistoryPrune']>()
        .mockReturnValue(Promise.resolve(preview)),
      'materials.requestHistoryPrune': vi
        .fn<StudyClient['materials.requestHistoryPrune']>()
        .mockReturnValue(Promise.resolve(failed))
    };

    const harness = rpcHandlersTransport(rpc);
    const toast = vi.spyOn(toastManager, 'add');

    render(
      <harness.wrapper>
        <MaterialLifecycle id={materialId('41')} />
      </harness.wrapper>
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: catalogs.english.PagePrune }));
    await user.click(screen.getByRole('button', { name: catalogs.english.PagePreview }));
    await user.click(
      await screen.findByRole('button', { name: catalogs.english.PageConfirmPrune })
    );
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', {
      name: catalogs.english.PageConfirmPrune
    });

    expect(confirm).toBeDisabled();
    expect(rpc['materials.requestHistoryPrune']).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox'), catalogs.english.DeleteConfirmationWord);
    await user.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      catalogs.english.PageCleanupFailed
    );
    expect(confirm).toBeDisabled();
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      title: catalogs.english.PageCleanupFailed,
      type: 'error'
    });
    const submitted = rpc['materials.requestHistoryPrune'].mock.calls[0]![0];

    expect(submitted.materialId).toBe(preview.materialId);
    expect(submitted.token).toBe(preview.token);
    expect(submitted.candidateIds).toEqual(preview.candidateIds);
    expect(submitted.operationId).toBeTruthy();
  }
);
