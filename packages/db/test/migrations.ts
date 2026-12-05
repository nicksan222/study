import { $ } from 'bun';

/** The repository's Drizzle migration folder. */
export const migrationsFolder = Bun.fileURLToPath(new URL('../drizzle', import.meta.url));

/** Top-level entries of a directory, sorted by name. */
export function directoryEntries(directory: string): string[] {
  return Array.from(new Bun.Glob('*').scanSync({ cwd: directory, onlyFiles: false })).sort();
}

/** Copies the migrations that `keep` accepts into `target`, which must not exist yet. */
export async function copyMigrations(
  target: string,
  keep: (entry: string) => boolean
): Promise<string> {
  await $`mkdir -p ${target}`.quiet();

  for (const entry of directoryEntries(migrationsFolder).filter(keep))
    await $`cp -R ${`${migrationsFolder}/${entry}`} ${`${target}/${entry}`}`.quiet();

  return target;
}
