import { OwnershipService } from '@study/server/testing';
import { Db } from '@study/server/testing/seed';
import { $ } from 'bun';

import { demoProjects } from './fixtures/index.ts';
import { seedScenario } from './harnesses/scenario.ts';
import type { ProjectDefinition } from './harnesses/scope.ts';
import type { SeedSummary } from './types.ts';

async function buildDatabase(path: string, projects: readonly ProjectDefinition[]) {
  const db = await Db.open(path);
  let summary: SeedSummary;

  try {
    summary = seedScenario(db, projects);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }

  await Db.validateSnapshot(path);

  return summary;
}

function parentDirectory(path: string): string {
  return Bun.fileURLToPath(new URL('.', Bun.pathToFileURL(path))).replace(/\/$/, '');
}

/** Replace only after a complete seed validates; share the application's exclusive ownership fence. */
export async function seedDatabase(
  path: string,
  projects: readonly ProjectDefinition[] = demoProjects
): Promise<SeedSummary> {
  const absolute = Bun.fileURLToPath(Bun.pathToFileURL(path));

  await $`mkdir -p ${parentDirectory(absolute)}`.quiet();

  const ownership = await new OwnershipService().acquire(absolute);
  let staging: string | undefined;

  try {
    staging = `${parentDirectory(ownership.path)}/.study-seed-${crypto.randomUUID()}`;
    await $`mkdir ${staging}`.quiet();

    const candidate = `${staging}/study.sqlite`;
    const summary = await buildDatabase(candidate, projects);

    // Recover committed WAL pages before replacement; closing removes the stale sidecars.
    if (await Bun.file(ownership.path).exists()) await Db.checkpointFile(ownership.path);
    else await $`rm -f ${ownership.path + '-wal'} ${ownership.path + '-shm'}`.quiet();

    await $`mv -f ${candidate} ${ownership.path}`.quiet();

    return summary;
  } finally {
    try {
      if (staging) await $`rm -rf ${staging}`.quiet();
    } finally {
      await ownership.release();
    }
  }
}
