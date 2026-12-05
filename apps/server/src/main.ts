import { serve } from './bootstrap.ts';
import { announceReady } from './core/config/process-readiness.ts';

const server = await serve();

announceReady({ url: server.url }, () => server.close());
