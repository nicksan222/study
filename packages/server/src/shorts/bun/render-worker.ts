import { serveIsolated } from '#core/isolation/bun';

import { renderShort } from './render-short.ts';

serveIsolated(renderShort);
