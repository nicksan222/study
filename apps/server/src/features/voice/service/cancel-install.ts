/** @file Cancels a specific active speech download and waits for cleanup. */

import { StudyError } from '@study/contracts';
import type { VoiceInstallationId } from '@study/contracts';
import { normalizeError } from '@study/server';
import { Effect } from 'effect';

export interface InstallationState {
  installation?: {
    id: VoiceInstallationId;
    controller: AbortController;
    finished: Promise<void>;
  };
}

export function cancelInstall(state: InstallationState, installationId: VoiceInstallationId) {
  return cancelActiveInstallation(state, installationId).pipe(Effect.as({}));
}

export function settleInstallation(state: InstallationState) {
  return cancelActiveInstallation(state).pipe(Effect.exit, Effect.asVoid);
}

function cancelActiveInstallation(state: InstallationState, installationId?: VoiceInstallationId) {
  return Effect.suspend(() => {
    const current = state.installation;

    if (!current || (installationId !== undefined && current.id !== installationId))
      return Effect.void;

    current.controller.abort();

    return Effect.tryPromise({ try: () => current.finished, catch: normalizeError }).pipe(
      Effect.andThen(
        Effect.fail(new StudyError('invalid_input', 'Speech model is already installed'))
      ),
      Effect.catchIf(
        (error) => error.kind === 'cancelled',
        () => Effect.void
      )
    );
  });
}
