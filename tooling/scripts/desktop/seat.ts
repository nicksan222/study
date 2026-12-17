/**
 * Keep a virtual pointer plugged into the headless desktop's seat (`bun run desktop`).
 *
 * A headless sway has no input devices, so its seat has no pointer and apps hold no
 * wl_pointer. Tools like wlrctl plug one in only while they run, and the app binds it too
 * late: their first click is lost. While this runs, the seat always has a pointer, and
 * `swaymsg seat - cursor set|press|release` reaches the app. It speaks the Wayland wire
 * protocol directly, so it needs nothing beyond Bun, and exits when sway does.
 */
import { optionalEnvironment } from '@study/env';
import type { Socket } from 'bun';

// Object 1 is wl_display. Client-created object ids only need to be unique on
// this connection, so fixed ids keep this tiny protocol client easy to audit.
const display = 1;

const registry = 2;

const sync = 3;

const seat = 4;

const manager = 5;

const pointer = 6;

const managerInterface = 'zwlr_virtual_pointer_manager_v1';

const words = (...values: number[]) => new Uint8Array(new Uint32Array(values).buffer);

/** A Wayland string: length-prefixed, NUL-terminated, 4-byte aligned. */
function string(text: string) {
  const data = new TextEncoder().encode(`${text}\0`);
  const padded = new Uint8Array(4 + data.length + (-data.length & 3));

  padded.set(words(data.length));
  padded.set(data, 4);

  return padded;
}

function concat(parts: Uint8Array[]) {
  const joined = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }

  return joined;
}

/** One request: object id, then size and opcode packed in a word, then the aligned body. */
function request(object: number, opcode: number, ...body: Uint8Array[]) {
  const payload = concat(body);

  return concat([words(object, ((8 + payload.length) << 16) | opcode), payload]);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const names = new Map<string, number>();

let pending = new Uint8Array(0);

let plugged = false;

/** Bind version 1 of both interfaces, then create a pointer associated with this seat. */
function plug(socket: Socket) {
  const seatName = names.get('wl_seat');
  const managerName = names.get(managerInterface);

  if (seatName === undefined || managerName === undefined)
    fail(`the compositor offers no ${managerInterface}`);

  // No motion requests are needed: swaymsg supplies motion and button events.
  socket.write(
    concat([
      request(registry, 0, words(seatName), string('wl_seat'), words(1, seat)),
      request(registry, 0, words(managerName), string(managerInterface), words(1, manager)),
      request(manager, 0, words(seat, pointer))
    ])
  );
  plugged = true;
}

function handle(socket: Socket, object: number, opcode: number, body: Uint8Array) {
  if (object === display && opcode === 0) fail('wayland protocol error');

  if (plugged) return;

  if (object === registry && opcode === 0) {
    const view = new DataView(body.buffer, body.byteOffset);

    names.set(
      new TextDecoder().decode(body.subarray(8, 8 + view.getUint32(4, true) - 1)),
      view.getUint32(0, true)
    );
  }

  // The sync callback marks the end of the initial batch of advertised globals.
  if (object === sync) plug(socket);
}

/** Dispatch complete messages while retaining a partial socket read for later. */
function receive(socket: Socket, chunk: Uint8Array) {
  pending = concat([pending, chunk]);

  while (pending.length >= 8) {
    const view = new DataView(pending.buffer, pending.byteOffset);
    const sizeAndOpcode = view.getUint32(4, true);
    const size = sizeAndOpcode >>> 16;

    if (size < 8 || pending.length < size) return;

    handle(socket, view.getUint32(0, true), sizeAndOpcode & 0xff_ff, pending.subarray(8, size));
    pending = pending.subarray(size);
  }
}

// Connect as a minimal Wayland client using the socket exported by desktop.env.
// Keeping this connection open keeps the virtual pointer object alive.
const connection = await Bun.connect({
  unix: `${optionalEnvironment('XDG_RUNTIME_DIR')}/${optionalEnvironment('WAYLAND_DISPLAY')}`,
  socket: {
    data: receive,
    close: () => process.exit(0)
  }
});

// Ask for the registry, then a sync callback bounding the initial globals.
connection.write(concat([request(display, 1, words(registry)), request(display, 0, words(sync))]));
