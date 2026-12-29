/// <reference lib="webworker" />
import { servePort } from '@study/server/port';

// The page calls as soon as the worker exists; hold those calls until the server answers.
const early: MessageEvent[] = [];

const hold = (event: MessageEvent) => early.push(event);

addEventListener('message', hold);

// Set by the preview build in vercel.sh, which ships the seeded library beside the app.
const sample = import.meta.env.VITE_SAMPLE_LIBRARY as string | undefined;

await servePort(self, {
  databasePath: '/library.db',
  initialLibrary: sample ? () => download(import.meta.env.BASE_URL + sample) : undefined
});

removeEventListener('message', hold);

for (const { data } of early) dispatchEvent(new MessageEvent('message', { data }));

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Sample library responded ${response.status}`);

  return new Uint8Array(await response.arrayBuffer());
}
