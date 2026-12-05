import { announceServer, serve } from './bootstrap.ts';

const server = await serve();

announceServer({ url: server.url }, () => server.close());
