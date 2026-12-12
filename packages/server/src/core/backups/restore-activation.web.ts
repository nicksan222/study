/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Reports that a Web Worker's database has no restore to apply.                      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `restore-activation.ts`, whose journal lives in a host directory.        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Backups cannot be written in a worker, so none is ever accepted or applied there. An     │
 * │ imported library is swapped in by `files.web.ts` as the database opens.                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export function noRestoreGeneration(_path: string): Promise<string | undefined> {
  return Promise.resolve(undefined);
}
