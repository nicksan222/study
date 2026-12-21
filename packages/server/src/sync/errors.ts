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

/** The remote answered an older head than this device last agreed on; its listing lags. */
export function remoteBehind() {
  return new StudyError('transient', 'The remote library copy is not up to date yet', {
    reason: 'sync.remote_behind'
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

/** This host cannot sync: it can neither take a provider's sign-in nor apply a pulled copy. */
export function syncUnavailable() {
  return new StudyError('unsupported', 'Library sync is not available here', {
    reason: 'sync.unavailable'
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
  const seconds = Number(retryAfter);
  // A throttled 429, or a 503 while the service sheds load, says when to try again.
  const retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;

  if (status === 429)
    return new StudyError('rate_limited', 'The sync provider is rate limiting requests', {
      retryAfterMs,
      reason: 'sync.provider_failed'
    });

  return new StudyError(
    status >= 500 ? 'transient' : 'internal',
    `The sync provider answered ${status}`,
    { retryAfterMs: status >= 500 ? retryAfterMs : null, reason: 'sync.provider_failed' }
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
