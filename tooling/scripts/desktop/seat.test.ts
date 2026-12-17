import { inheritedEnvironment } from '@study/env';
import { test } from '@study/tooling/testing/unit';

const script = Bun.fileURLToPath(new URL('./seat.ts', import.meta.url));

const words = (...values: number[]) => new Uint8Array(new Uint32Array(values).buffer);

/** A registry `global` event for an interface whose name fills whole words with its NUL. */
function advertise(name: number, label: string) {
  const text = new TextEncoder().encode(`${label}\0`);
  const body = new Uint8Array(8 + text.length + (-text.length & 3) + 4);

  body.set(words(name, text.length));
  body.set(text, 8);
  body.set(words(1), body.length - 4);

  return [words(2, ((8 + body.length) << 16) | 0), body];
}

test.runIf(process.platform !== 'win32').for([false, true])(
  'the seat helper reports the compositor response after pointer creation (rejected %s)',
  async (rejected, { temporaryDirectory, spawnTestProcess, withinTestDeadline, expect }) => {
    const { path: runtime } = await temporaryDirectory({ prefix: 'study-seat-' });
    const created = Promise.withResolvers<Uint8Array>();
    let received = new Uint8Array(0);
    const compositor = Bun.listen({
      unix: `${runtime}/wayland-test`,
      socket: {
        open(socket) {
          // Globals arrive before the sync callback, as a compositor sends them.
          for (const part of [
            ...advertise(7, 'wl_seat'),
            ...advertise(9, 'zwlr_virtual_pointer_manager_v1'),
            words(3, 12 << 16, 0)
          ])
            socket.write(part);
        },
        data(socket, chunk) {
          received = new Uint8Array([...received, ...chunk]);

          // get_registry (12) + sync (12), two binds, then create_virtual_pointer (16).
          const view = new DataView(received.buffer);
          const last = received.length - 16;

          if (last > 24 && view.getUint32(last, true) === 5) {
            created.resolve(received);

            if (rejected) socket.end(words(1, 24 << 16, 5, 0, 1, 0));
          }
        }
      }
    });

    try {
      const helper = spawnTestProcess([process.execPath, script], {
        env: inheritedEnvironment({ XDG_RUNTIME_DIR: runtime, WAYLAND_DISPLAY: 'wayland-test' }),
        stdout: 'ignore',
        stderr: 'pipe'
      });
      const requests = await withinTestDeadline(created.promise);
      const text = new TextDecoder().decode(requests);

      expect([...new Uint32Array(requests.slice(0, 24).buffer)]).toEqual([
        1,
        (12 << 16) | 1,
        2,
        1,
        12 << 16,
        3
      ]);
      expect(text).toContain('wl_seat\0');
      expect(text).toContain('zwlr_virtual_pointer_manager_v1\0');
      expect([...new Uint32Array(requests.slice(-16).buffer)]).toEqual([5, 16 << 16, 4, 6]);

      // The helper holds the pointer until the compositor goes away.
      if (!rejected) compositor.stop(true);

      expect(await withinTestDeadline(helper.exited)).toBe(rejected ? 1 : 0);

      if (rejected)
        expect(await new Response(helper.stderr).text()).toContain('wayland protocol error');
    } finally {
      compositor.stop(true);
    }
  }
);
