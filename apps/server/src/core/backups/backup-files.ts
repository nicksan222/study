/** Private on-disk primitives for backup artifacts, built on Bun file and shell APIs. */

import { StudyError } from '@study/contracts';
import { $ } from 'bun';

/** POSIX file modes; Windows has none. */
const posix = process.platform !== 'win32';

export const invalidBackup = () =>
  new StudyError('invalid_input', 'Invalid or incompatible backup');

export const join = (directory: string, name: string) =>
  `${directory}${/[\\/]$/.test(directory) ? '' : '/'}${name}`;

export const exists = (path: string) => Bun.file(path).exists();

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await Bun.file(path).stat()).isDirectory();
  } catch {
    return false;
  }
}

export async function remove(path: string): Promise<void> {
  if (await exists(path)) await Bun.file(path).delete();
}

export async function removeDatabase(path: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm', '-journal']) await remove(path + suffix);
}

export async function restrict(path: string, mode: number): Promise<void> {
  if (posix) await $`chmod ${mode.toString(8)} ${path}`.quiet();
}

export async function privateDirectory(path: string): Promise<void> {
  await $`mkdir -p ${path}`.quiet();

  if (!(await Bun.file(path).stat()).isDirectory()) throw invalidBackup();

  await restrict(path, 0o700);
}

export function readDirectory(path: string): string[] {
  return Array.from(new Bun.Glob('*').scanSync({ cwd: path, onlyFiles: true, dot: false }));
}

export async function fileSize(path: string): Promise<number> {
  return (await Bun.file(path).stat()).size;
}

/** Reads a regular file of at most `maximum` bytes. */
export async function boundedRead(path: string, maximum: number): Promise<Uint8Array> {
  const file = Bun.file(path);
  const stat = await file.stat();

  if (!stat.isFile() || stat.size > maximum || stat.size < 1) throw invalidBackup();

  const bytes = await file.bytes();

  if (bytes.length !== stat.size) throw invalidBackup();

  return bytes;
}

export async function writeExclusive(path: string, bytes: Uint8Array | string): Promise<void> {
  if (await exists(path)) throw invalidBackup();

  await Bun.write(path, bytes);
  await restrict(path, 0o600);
}

/** Same-filesystem rename replaces the target atomically. */
export async function rename(from: string, to: string): Promise<void> {
  await $`mv -f ${from} ${to}`.quiet();
}

/** Writes beside the target and renames over it, so readers see the old or the whole new file. */
export async function durableWrite(path: string, bytes: Uint8Array | string): Promise<void> {
  const temporary = path + '.writing';

  await remove(temporary);
  await writeExclusive(temporary, bytes);
  await rename(temporary, path);
}
