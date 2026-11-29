import { test } from '@study/testing';

import type * as Controls from './model-controls';

let VoiceModelSetup: typeof Controls.VoiceModelSetup;

let VoiceLanguageRow: typeof Controls.VoiceLanguageRow;

let failure: unknown;

let download: { installationId?: string } | undefined;

let cancellation: unknown;

let installations: number;

let refreshes: number;

test.unit.beforeEach(async ({ mock }) => {
  failure = undefined;
  download = undefined;
  cancellation = undefined;
  installations = 0;
  refreshes = 0;
  const mutation = () => ({ isPending: false, isError: false, reset() {} });

  mock('@study/contracts/react', () => ({
    rpc: {
      voice: {
        status: {
          useQuery: () => ({
            data: {
              state: download ? 'downloading' : 'missing',
              downloadedBytes: 0,
              totalBytes: 1,
              ...download,
              modelId: 'active',
              models: [
                {
                  id: 'other',
                  name: 'Other recognizer',
                  languages: ['de', 'en', 'fr'],
                  languageDetection: 'automatic'
                },
                {
                  id: 'active',
                  name: 'Active recognizer',
                  languages: ['it'],
                  languageDetection: 'automatic'
                }
              ]
            },
            isPending: false,
            isError: false,
            refetch: () => {
              refreshes++;
            }
          })
        },
        install: {
          useMutation: () => ({
            ...mutation(),
            isError: true,
            error: failure,
            mutateAsync: async () => {
              installations++;
            }
          })
        },
        cancelInstall: {
          useMutation: () => ({
            ...mutation(),
            mutateAsync: async (input: unknown) => {
              cancellation = input;
            }
          })
        },
        remove: { useMutation: mutation }
      }
    }
  }));
  ({ VoiceModelSetup, VoiceLanguageRow } = await import('./model-controls'));
});

test.unit.stable(
  'uses the active server model rather than the first catalog entry',
  ({ render, screen, expect }) => {
    render(
      <>
        <VoiceModelSetup close={null} start={null} />
        <VoiceLanguageRow />
      </>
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
  ({ render, screen, expect }) => {
    failure = { kind: 'cancelled', message: 'Cancelled', retryAfterMs: null };
    render(<VoiceModelSetup close={null} start={null} />);
    expect(
      screen.queryByText('Could not update the voice model. Check your connection and retry.')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download model' })).toBeEnabled();
  }
);

test.unit.stable('retries an actual download failure', ({ render, screen, expect, fireEvent }) => {
  failure = { kind: 'transient', message: 'Unavailable', retryAfterMs: null };
  render(<VoiceModelSetup close={null} start={null} />);
  expect(
    screen.getByText('Could not update the voice model. Check your connection and retry.')
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(installations).toBe(1);
  expect(refreshes).toBe(0);
});

test.unit.stable(
  'only cancels the installation identified by the displayed download',
  ({ render, screen, fireEvent, expect }) => {
    download = {};
    const { rerender } = render(<VoiceModelSetup close={null} start={null} />);

    expect(screen.getByRole('button', { name: 'Cancel download' })).toBeDisabled();

    const installationId = crypto.randomUUID();

    download = { installationId };
    rerender(<VoiceModelSetup close={null} start={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel download' }));

    expect(cancellation).toEqual({ installationId });
  }
);
