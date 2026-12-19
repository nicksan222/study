import { worker } from '@study/client/backend';

/** The whole server runs in this tab's worker, on a database kept in the browser's private storage. */
export default worker(
  () =>
    new Worker(new URL('./server.worker.ts', import.meta.url), { type: 'module', name: 'study' })
);
