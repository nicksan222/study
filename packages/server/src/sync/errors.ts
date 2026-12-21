import { StudyError } from '#api/errors';

/** Another device moved the remote head, or both sides changed since they last agreed. */
export function syncConflict() {
  return new StudyError('invalid_input', 'Library sync conflicts with the remote copy', {
    reason: 'sync.conflict'
  });
}

/** A pulled copy waits for a restart; nothing may be read or applied over it until then. */
export function restartRequired() {
  return new StudyError('invalid_input', 'A synced library awaits a restart', {
    reason: 'sync.restart_required'
  });
}

/** The remote holds an object that does not match the name or manifest that refers to it. */
export function invalidRemote() {
  return new StudyError('internal', 'The remote library copy is invalid', {
    reason: 'sync.invalid_remote'
  });
}

/** A backup participant found the library in a state it cannot prepare for leaving the device. */
export function invalidLibrary() {
  return new StudyError('internal', 'The library cannot be prepared for sync', {
    reason: 'sync.invalid_library'
  });
}

/** The library exceeds the size a staged restore accepts. */
export function libraryTooLarge() {
  return new StudyError('unsupported', 'The library is too large to sync', {
    reason: 'sync.too_large'
  });
}

/** The browser host reads its library but cannot replace it with a pulled copy. */
export function applyUnavailable() {
  return new StudyError('unsupported', 'A synced library cannot be applied in the browser', {
    reason: 'sync.apply_unavailable'
  });
}

export function remoteMissing() {
  return new StudyError('not_found', 'The remote holds no library copy');
}

/** No provider is registered under the requested id. */
export function unknownProvider() {
  return new StudyError('invalid_input', 'Unknown sync provider', {
    reason: 'sync.unknown_provider'
  });
}

/** The provider needs an app registration this build was not given. */
export function providerNotConfigured() {
  return new StudyError('config', 'The sync provider is not configured', {
    reason: 'sync.not_configured'
  });
}

/** Syncing needs a connected account. */
export function notConnected() {
  return new StudyError('invalid_input', 'The sync provider is not connected', {
    reason: 'sync.not_connected'
  });
}

export function unknownConnectAttempt() {
  return new StudyError('invalid_input', 'Unknown sync connection attempt');
}

export function connectCancelled() {
  return new StudyError('cancelled', 'Sync connection cancelled');
}

/** The authorization could not be completed. */
export function connectFailed(cause: unknown) {
  return new StudyError('auth', 'The sync provider did not grant access', {
    cause,
    reason: 'sync.connect_failed'
  });
}

/** The provider no longer accepts the saved grant; the account must be connected again. */
export function reconnectRequired(cause?: unknown) {
  return new StudyError('auth', 'The sync account must be connected again', {
    cause,
    reason: 'sync.reconnect_required'
  });
}

/** The provider answered a request with a status the store does not expect. */
export function providerFailed(status: number, retryAfter?: string | null) {
  if (status === 429) {
    const seconds = Number(retryAfter);

    return new StudyError('rate_limited', 'The sync provider is rate limiting requests', {
      retryAfterMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
      reason: 'sync.provider_failed'
    });
  }

  return new StudyError(
    status >= 500 ? 'transient' : 'internal',
    `The sync provider answered ${status}`,
    { reason: 'sync.provider_failed' }
  );
}

/** A discovered provider is not a `SyncProvider`, or its id is not a unique lowercase slug. */
export function invalidProvider() {
  return new StudyError('internal', 'Sync providers need unique lowercase slug ids');
}

/** The provider granted no refresh token, so the connection would end with the access token. */
export function refreshNotGranted() {
  return new StudyError('auth', 'The sync provider granted no lasting access', {
    reason: 'sync.connect_failed'
  });
}
