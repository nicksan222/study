import { Db } from '../../../src/core/database/index.ts';

async function main() {
  const [, , source, target] = Bun.argv;

  if (!source || !target) throw new Error('Provide source and destination database paths');

  const db = await Db.openSnapshot(source);

  // A long-lived server/test timer must not be needed to deliver native completion.
  let watchdogFired = false;

  const watchdog = setTimeout(() => {
    watchdogFired = true;
  }, 5000);

  try {
    await db.snapshot(target);
    // Startup I/O may deliver the first completion; the second copy has no such wakeup.
    await db.snapshot(target);

    if (watchdogFired) throw new Error('Snapshot completion waited for the idle watchdog');
  } finally {
    clearTimeout(watchdog);
    db.close();
  }
}

await main();
