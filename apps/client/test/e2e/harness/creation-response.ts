import { noteSchema, rpcPath, wire } from '@study/server/api';
import type { Note } from '@study/server/api';
import type { Page } from 'playwright';

const creationPath = `${rpcPath}/notes/createUntitledNote`;

/** The note a successful creation committed, read with the production wire codec. */
export function createdNote(body: unknown): Note {
  return noteSchema.parse(wire.deserialize(body));
}

type Receipt = { readonly note: Note };

/**
 * One owned creation loss: the real server commits the note, the journey observes the committed
 * receipt, and the page never receives it. A failed creation reaches the page unchanged, since it
 * cannot prove a commit.
 */
export function creationResponse() {
  let armed = false;
  let consumed = false;
  let settled = false;
  const held = Promise.withResolvers<Receipt>();
  const dropped = Promise.withResolvers<void>();

  // Teardown may reject before a journey starts waiting.
  void held.promise.catch(() => undefined);
  const settle = (outcome: { receipt: Receipt } | { error: Error }) => {
    if (settled) return;

    settled = true;

    if ('receipt' in outcome) held.resolve(outcome.receipt);
    else held.reject(outcome.error);
  };

  return {
    /** Intercepts the page's creations; only the first after arming loses its response. */
    async route(page: Page) {
      await page.route(
        (url) => url.pathname === creationPath,
        async (route) => {
          if (!armed || consumed) return route.fallback();

          consumed = true;
          let response: Awaited<ReturnType<typeof route.fetch>>;

          try {
            response = await route.fetch();
          } catch (cause) {
            settle({ error: new Error('Creation response failed before receipt', { cause }) });

            return route.abort().catch(() => undefined);
          }

          let note: Note | undefined;

          try {
            note = response.ok() ? createdNote(await response.json()) : undefined;
          } catch (cause) {
            settle({ error: new Error('Invalid creation response', { cause }) });
          }

          if (!note) {
            settle({ error: new Error('Creation failed without committing a note') });

            return route.fulfill({ response });
          }

          settle({ receipt: { note } });
          await dropped.promise;
          await route.abort('connectionreset').catch(() => undefined);
        }
      );
    },
    arm() {
      if (armed) throw new Error('Creation response loss is one-shot');

      armed = true;

      return {
        held: held.promise,
        async drop() {
          await held.promise;
          dropped.resolve();
        }
      };
    },
    close() {
      settle({ error: new Error('Creation response owner closed before commit') });
      dropped.resolve();
    }
  };
}
