/** The backend of the app being built; each app's `vite.config.ts` points this at its `backend.ts`. */
declare module 'study:backend' {
  import type { Backend } from './lib/api/backend.ts';

  const backend: Backend;

  export default backend;
}
