import { z } from 'zod';

const libraryStatusSchema = z.strictObject({ libraryStatus: z.enum(['waiting', 'ready']) });

/**
 * What a server behind a message port says about its library, beside its procedure answers:
 * `waiting` while another tab holds the library, then `ready` once this server may open it.
 */
export type LibraryStatus = z.infer<typeof libraryStatusSchema>['libraryStatus'];

/** The message that carries `libraryStatus`. */
export function libraryStatusMessage(libraryStatus: LibraryStatus) {
  return { libraryStatus };
}

/** The status `message` carries, or `undefined` for any other traffic on the port. */
export function readLibraryStatus(message: unknown): LibraryStatus | undefined {
  return libraryStatusSchema.safeParse(message).data?.libraryStatus;
}
