/** Owner-only database files on Bun file and shell APIs; Windows has no POSIX modes. */

import { $ } from 'bun';
import type { BunFile } from 'bun';

import { temporaryRoot } from '#core/config/bun';

const posix = process.platform !== 'win32';

async function restrictToOwner(path: string): Promise<void> {
  if (posix) await $`chmod 600 ${path}`.quiet();
}

async function isSymbolicLink(path: string): Promise<boolean> {
  return posix && (await $`test -L ${path}`.nothrow().quiet()).exitCode === 0;
}

/** Creates a missing database file from `initial` and restricts it to its owner; a symbolic link is refused. */
export async function preparePrivateFile(path: string, initial: BunFile): Promise<void> {
  if (await isSymbolicLink(path)) throw new Error('Database path must not be a symbolic link');

  if (!(await Bun.file(path).exists()))
    await publishPrivateFile(path, (await initial.exists()) ? initial : '', '-n');

  await restrictToOwner(path);
}

/** Writes an owner-only file beside the target, then renames over it. */
export function replaceFile(path: string, bytes: Uint8Array): Promise<void> {
  return publishPrivateFile(path, bytes, '-f');
}

/** Lets `write` fill an empty owner-only file beside the target, then renames it over the target. */
export function replaceFileWith(
  path: string,
  write: (temporary: string) => void | Promise<void>
): Promise<void> {
  return publishPrivateFile(path, write, '-f');
}

async function publishPrivateFile(
  path: string,
  contents: BunFile | Uint8Array | string | ((temporary: string) => void | Promise<void>),
  mode: '-n' | '-f'
): Promise<void> {
  const temporary = `${path}.${crypto.randomUUID()}.partial`;

  try {
    await Bun.write(temporary, '');
    await restrictToOwner(temporary);
    await (typeof contents === 'function' ? contents(temporary) : Bun.write(temporary, contents));
    await $`mv ${mode} ${temporary} ${path}`.quiet();
  } finally {
    if (await Bun.file(temporary).exists()) await Bun.file(temporary).delete();
  }
}

/** A fresh private directory under the system temporary root. */
export async function temporaryDirectory(prefix: string) {
  const root = temporaryRoot().replace(/[\\/]+$/, '');
  const path = `${root}/${prefix}${crypto.randomUUID()}`;

  await $`mkdir -p ${path}`.quiet();

  if (posix) await $`chmod 700 ${path}`.quiet();

  return {
    path,
    [Symbol.asyncDispose]: async () => {
      await $`rm -rf ${path}`.quiet();
    }
  };
}
