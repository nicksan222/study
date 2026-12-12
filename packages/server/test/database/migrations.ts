import { $ } from 'bun';

/** The repository's Drizzle migration folder. */
export const migrationsFolder = Bun.fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Top-level entries of a directory, sorted by name. */
export function directoryEntries(directory: string): string[] {
  return Array.from(new Bun.Glob('*').scanSync({ cwd: directory, onlyFiles: false })).sort();
}

/** Copy the migration history before asking Drizzle Kit to generate into it. */
export async function copyMigrations(target: string): Promise<string> {
  await $`cp -R ${migrationsFolder} ${target}`.quiet();

  return target;
}
