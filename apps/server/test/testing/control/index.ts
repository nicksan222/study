/**
 * @file What a process driving a launched test application imports: its control client, the
 * launch and peer protocol, and agent definitions. Nothing here loads application modules.
 */
export { createControlClient } from './client.ts';
export type { ControlClient } from './client.ts';
export * from './contract.ts';
export * from './agents.ts';

/** The entry a driving process starts with `bun`, from the server package directory. */
export const launcher = {
  entry: Bun.fileURLToPath(new URL('./main.ts', import.meta.url)),
  cwd: Bun.fileURLToPath(new URL('../../../', import.meta.url))
} as const;
