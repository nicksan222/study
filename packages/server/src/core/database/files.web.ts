/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Prepares database files in a Web Worker's origin private file system.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `ensurePrivateFile`, which seeds and restricts a host file.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The storage pool creates a missing file when SQLite opens it, and the origin's storage   │
 * │ is private to it, so the migrator builds the schema from empty without a seed.           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export function ensurePoolFile(_path: string, _initial: unknown): Promise<void> {
  return Promise.resolve();
}
