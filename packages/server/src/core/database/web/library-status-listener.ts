import type { LibraryStatus } from '#api/library-status';

/** Told when opening the library waits for another tab, and again when the wait is over. */
export abstract class LibraryStatusListener {
  abstract changed(status: LibraryStatus): void;
}
