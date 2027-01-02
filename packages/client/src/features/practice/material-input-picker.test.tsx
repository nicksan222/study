import { catalogs } from '@study/localization';
import { executionIdSchema, projectIdSchema } from '@study/server/api';
import type { Execution } from '@study/server/api';

import { test } from '#client/test/scenarios.tsx';

import { importedSource } from '../material-library/test/support';
import { MaterialInputPicker } from './material-input-picker';

const copy = catalogs.english;

for (const { state, execution, explanation } of [
  {
    state: 'paused',
    execution: { status: 'suspended', outcome: null, configurationWaitReason: 'auth' },
    explanation: copy.NoteWaitAuth
  },
  {
    state: 'rejected by the model',
    execution: { status: 'completed', outcome: 'failure', failureKind: 'unsupported' },
    explanation: copy.SourceExtractionModelRejected
  },
  {
    state: 'failed',
    execution: { status: 'completed', outcome: 'failure', failureKind: 'internal' },
    explanation: copy.UploadedMaterialsFailed
  }
] satisfies { state: string; execution: Partial<Execution>; explanation: string }[])
  test(`explains a material whose extraction is ${state}`, async ({ rpc, react, expect }) => {
    rpc.given({
      'sources.list': { items: [importedSource], next: null },
      'sources.currentExtraction': null,
      'sources.importCapability': {
        kind: 'image',
        recognized: true,
        status: 'unavailable',
        path: 'vision',
        reason: 'provider_unverified',
        provider: { authentication: 'signed_out', capability: 'unverified' }
      },
      'sources.sourceProcessing': {
        sourceId: importedSource.id,
        revision: 1,
        requestId: 'request-1',
        documentId: null,
        publishedRequestId: null,
        requestedAtMs: 1
      },
      'workflows.executions': {
        items: [
          {
            id: executionIdSchema.parse('ingestion'),
            workflow: 'sources.ingestion',
            correlationId: 'request-1',
            failureKind: null,
            configurationWaitReason: null,
            canCancel: false,
            createdAtMs: 10n,
            updatedAtMs: 11n,
            ...execution
          }
        ],
        next: null
      }
    });
    react.render(
      <MaterialInputPicker
        project={projectIdSchema.parse(1n)}
        query=""
        inputs={[]}
        onChange={() => undefined}
        disabled={false}
      />
    );

    expect(await react.screen.findByText(explanation, { exact: false })).toBeVisible();
  });
