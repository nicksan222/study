/** A fresh database path; `removeDatabase` deletes it with its journal files. */
export function temporaryDatabase(): string {
  return `/tmp/study-${crypto.randomUUID()}.sqlite`;
}

export async function removeDatabase(path: string): Promise<void> {
  for (const file of [
    path,
    `${path}-wal`,
    `${path}-shm`,
    `${path}-journal`,
    `${path}-changes`,
    `${path}-info`,
    `${path}-wal-revert`
  ]) {
    const handle = Bun.file(file);

    if (await handle.exists()) await handle.delete();
  }

  await Bun.$`rm -rf ${path + '.backups'} ${path + '.device'}`.quiet();
}
