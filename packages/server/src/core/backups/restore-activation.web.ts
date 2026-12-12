/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Reports that a Web Worker's database has no restore to apply.                      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `restore-activation.ts`, whose journal lives in a host directory.        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Backups cannot be written in a worker, so none is ever accepted or applied there.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export function activateNoRestore(_path: string): Promise<void> {
  return Promise.resolve();
}

export function noRestoreGeneration(_path: string): Promise<string | undefined> {
  return Promise.resolve(undefined);
}
