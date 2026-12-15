import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

/** An OpenTelemetry collector accepting gzipped export batches on any signal path. */
export const telemetryCollector = defineStub({
  routes: {
    export: {
      method: 'POST',
      path: '/*',
      response: z.object({}),
      default: { body: {} }
    }
  }
});
