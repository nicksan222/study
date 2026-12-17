import { text } from '../shared.ts';

export const role = {
  role: 'internal',
  reason: 'Durable workflow state survives restarts'
} as const;

/** The device a library opened outside the sync engine runs as; a synced open adopts its rows. */
export const localDevice = 'local';

/** The device that started a run or raised a signal; only it works on the row. */
export const device = () => text().notNull().default(localDevice);
