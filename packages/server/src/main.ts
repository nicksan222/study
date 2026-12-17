import { optionalEnvironment } from '@study/env';

import { announceServer, serve } from './bootstrap.ts';

const server = await serve({ observe: optionalEnvironment('STUDY_OBSERVE') === '1' });

announceServer({ url: server.url }, () => server.close());
