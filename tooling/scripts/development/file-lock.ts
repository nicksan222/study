import { dlopen, FFIType } from 'bun:ffi';

/**
 * Opens `path` for an advisory `flock`, creating it with `mode`. The descriptor is
 * close-on-exec, so no child process inherits the lock. Returns nothing when the file
 * cannot be opened.
 */
export function openLockFile(path: string, mode: number) {
  const { open, flock, close } = dlopen('libc.so.6', {
    open: { args: [FFIType.cstring, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    close: { args: [FFIType.i32], returns: FFIType.i32 }
  }).symbols;
  // O_RDWR | O_CREAT | O_APPEND | O_CLOEXEC
  const descriptor = open(
    new TextEncoder().encode(`${path}\0`),
    0o2 | 0o100 | 0o2000 | 0o2000000,
    mode
  );

  if (descriptor < 0) return undefined;

  return {
    /** Takes the exclusive lock without waiting; false while another holder has it. */
    tryLock: () => flock(descriptor, 2 | 4) === 0,
    /** Closes the descriptor, which releases the lock. */
    close: () => {
      close(descriptor);
    }
  };
}
