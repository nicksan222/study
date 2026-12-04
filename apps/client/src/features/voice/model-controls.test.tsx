import { StudyError, voiceInstallationIdSchema } from '@study/contracts';
import type { CancelInstallInput } from '@study/contracts';
import { test } from '@study/testing';

import { orpc, rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { RpcTestTransport } from '#client/lib/api/testing.tsx';

import type * as Controls from './model-controls';

let VoiceModelSetup: typeof Controls.VoiceModelSetup;

let VoiceLanguageRow: typeof Controls.VoiceLanguageRow;

let failure: StudyError | undefined;

let download: { installationId?: CancelInstallInput['installationId'] } | undefined;

let cancellation: { readonly installationId: string } | undefined;

let installations: number;

let api: RpcTestTransport;

function status() {
  return {
    state: download ? ('downloading' as const) : ('missing' as const),
    downloadedBytes: 0,
    totalBytes: 1,
    ...download,
    modelId: 'active',
    models: [
      {
        id: 'other',
        name: 'Other recognizer',
        languages: ['de', 'en', 'fr'],
        languageDetection: 'automatic' as const
      },
      {
        id: 'active',
        name: 'Active recognizer',
        languages: ['it'],
        languageDetection: 'automatic' as const
      }
    ]
  };
}

/** Show the server's current status, as its next poll would. */
function publishStatus() {
  api.queryClient.setQueryData(orpc.voice.status.queryKey({ input: {} }), status());
}

test.unit.beforeEach(async () => {
  failure = undefined;
  download = undefined;
  cancellation = undefined;
  installations = 0;
  api = rpcHandlersTransport({
    'voice.status': status,
    'voice.install': () => {
      installations++;

      if (failure) throw failure;

      return {};
    },
    'voice.cancelInstall': (input) => {
      cancellation = input;

      return {};
    },
    'voice.remove': () => ({})
  });
  publishStatus();
  ({ VoiceModelSetup, VoiceLanguageRow } = await import('./model-controls'));
});

test.unit.stable(
  'uses the active server model rather than the first catalog entry',
  ({ render, screen, expect }) => {
    render(
      <>
        <VoiceModelSetup close={null} start={null} />
        <VoiceLanguageRow />
      </>,
      { wrapper: api.wrapper }
    );
    expect(screen.getByText('Recognition model').nextElementSibling).toHaveTextContent(
      'Active recognizer'
    );
    expect(screen.queryByText('Other recognizer')).not.toBeInTheDocument();
    expect(screen.getByText('Status').nextElementSibling).toHaveTextContent('Not installed');
    expect(screen.getByText(/1 supported language\./)).toBeInTheDocument();
    expect(screen.getByText('Automatic detection')).toBeInTheDocument();
  }
);

test.unit.stable(
  'does not present an intentionally cancelled transport download as a failure',
  async ({ render, screen, userEvent, waitFor, expect }) => {
    failure = new StudyError('cancelled', 'Cancelled');
    render(<VoiceModelSetup close={null} start={null} />, { wrapper: api.wrapper });
    await userEvent.click(screen.getByRole('button', { name: 'Download model' }));
    await waitFor(() => expect(installations).toBe(1));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Download model' })).toBeEnabled()
    );
    expect(
      screen.queryByText('Could not update the voice model. Check your connection and retry.')
    ).not.toBeInTheDocument();
  }
);

test.unit.stable(
  'retries an actual download failure',
  async ({ render, screen, userEvent, waitFor, expect }) => {
    failure = new StudyError('transient', 'Unavailable');
    render(<VoiceModelSetup close={null} start={null} />, { wrapper: api.wrapper });
    await userEvent.click(screen.getByRole('button', { name: 'Download model' }));
    expect(
      await screen.findByText('Could not update the voice model. Check your connection and retry.')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(installations).toBe(2));
  }
);

test.unit.stable(
  'only cancels the installation identified by the displayed download',
  async ({ render, screen, fireEvent, act, waitFor, expect }) => {
    download = {};
    publishStatus();
    render(<VoiceModelSetup close={null} start={null} />, { wrapper: api.wrapper });

    expect(screen.getByRole('button', { name: 'Cancel download' })).toBeDisabled();

    const installationId = voiceInstallationIdSchema.parse(crypto.randomUUID());

    download = { installationId };
    await act(async () => publishStatus());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel download' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel download' }));

    await waitFor(() => expect(cancellation).toEqual({ installationId }));
  }
);
