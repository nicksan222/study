import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';

import { anonymize } from './anonymize.ts';

// Vercel Web Analytics counts page views; Speed Insights reports Core Web Vitals per route.
inject({ mode: 'production', beforeSend: (event) => ({ ...event, url: anonymize(event.url) }) });

injectSpeedInsights({
  beforeSend: (event) => {
    const url = anonymize(event.url);

    return { ...event, url, route: new URL(url).pathname };
  }
});
