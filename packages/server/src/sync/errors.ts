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

/** The write-ahead log could not be emptied while readers or writers held it. */
export function libraryBusy() {
  return new StudyError('transient', 'The library is busy', { reason: 'sync.library_busy' });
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
