/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Provides Bun filesystem helpers for disposable integration fixtures.               │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Runs filesystem operations on isolated POSIX fixture paths.                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Callers own cleanup of all temporary directories.                                        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { $ } from 'bun';

const collapse = (value: string) => value.replace(/\/{2,}/g, '/');

export const path = {
  join: (...parts: string[]) => collapse(parts.filter(Boolean).join('/')),
  dirname: (value: string) => value.slice(0, Math.max(value.lastIndexOf('/'), 1)),
  /** Absolute paths win, as with a shell `cd`; relative input resolves from the working directory. */
  resolve: (...parts: string[]) => {
    const base = Bun.pathToFileURL(`${process.cwd()}/`);
    const url = parts.reduce(
      (current, part) => new URL(part.endsWith('/') ? part : `${part}/`, current),
      base
    );

    return Bun.fileURLToPath(url).replace(/(.)\/$/, '$1');
  }
};

async function stat(target: string) {
  try {
    return await Bun.file(target).stat();
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return undefined;

    throw error;
  }
}

export const fs = {
  exists: async (target: string) => (await stat(target)) !== undefined,
  isDirectory: async (target: string) => (await stat(target))?.isDirectory() ?? false,
  makeDirectory: async (target: string) => {
    await $`mkdir -p ${target}`.quiet();
  },
  remove: async (target: string) => {
    await $`rm -rf ${target}`.quiet();
  },
  copy: async (source: string, target: string) => {
    await Bun.write(target, Bun.file(source));
  },
  /** Immediate children, including dot entries. */
  entries: (directory: string) =>
    Array.fromAsync(new Bun.Glob('*').scan({ cwd: directory, dot: true, onlyFiles: false })),
  /** Regular files below a directory, relative to it; symlinks are not followed. */
  files: (directory: string) =>
    Array.fromAsync(
      new Bun.Glob('**/*').scan({
        cwd: directory,
        dot: true,
        onlyFiles: true,
        followSymlinks: false
      })
    )
};
