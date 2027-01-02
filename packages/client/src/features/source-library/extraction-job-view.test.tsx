import { catalogs } from '@study/localization';
import type { SourceId } from '@study/server/api';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { test } from '#client/test/scenarios.tsx';

import type { ExtractionJob } from './extraction-job';
import { ExtractionSummary } from './extraction-job-view';

const copy = catalogs.english;

const SOURCE = 7n as SourceId;

const job = (state: Pick<ExtractionJob, 'status' | 'summary' | 'retryRevision'>) => ({
  ...state,
  sidebar: 'UploadedMaterialsFailed' as const,
  retained: false
});

test('forgets that a retry failed once the extraction moves on', async ({ rpc, expect }) => {
  rpc.handle({ 'sources.requestProcessing': () => Promise.reject(new Error('unreachable')) });
  const summary = (state: ExtractionJob) => (
    <ExtractionSummary sourceId={SOURCE} job={state} allowRetry />
  );
  const failed = job({ status: 'failed', summary: 'SourceExtractionFailed', retryRevision: 1 });
  const view = render(summary(failed), { wrapper: rpc.wrapper });

  await userEvent.setup().click(screen.getByRole('button', { name: copy.UploadedMaterialsRetry }));
  await screen.findByText(copy.UploadedMaterialsRetryFailed);

  view.rerender(summary(job({ status: 'queued', summary: 'MaterialExtractionQueued' })));
  expect(screen.queryByText(copy.UploadedMaterialsRetryFailed)).toBeNull();

  view.rerender(summary({ ...failed, retryRevision: 2 }));
  expect(screen.getByRole('button', { name: copy.UploadedMaterialsRetry })).toBeEnabled();
  expect(screen.queryByText(copy.UploadedMaterialsRetryFailed)).toBeNull();
});
