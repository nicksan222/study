import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { createStudyClient } from '@study/contracts';

export const client = createStudyClient({ url: 'http://localhost' });
export const orpc = createTanstackQueryUtils(client);
