import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

/** A website serving HTML pages for link sources. */
export const webSite = defineStub({
  routes: {
    page: {
      method: 'GET',
      path: '/*',
      response: z.string(),
      contentType: 'text/html'
    }
  }
});
