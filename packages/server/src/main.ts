import { announceServer, serve } from './bootstrap.ts';

const server = await serve({ observe: Bun.env.STUDY_OBSERVE === '1' });

announceServer({ url: server.url }, () => server.close());
