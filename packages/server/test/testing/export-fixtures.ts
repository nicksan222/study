import { strToU8, zipSync } from 'fflate';

export const exportFile = (path: string, content: string | Uint8Array) => ({
  path,
  content: (typeof content === 'string' ? new TextEncoder().encode(content) : content).toBase64()
});

export const archive = (entries: Record<string, string | Uint8Array>) =>
  zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([path, content]) => [
        path,
        typeof content === 'string' ? strToU8(content) : content
      ])
    )
  );
