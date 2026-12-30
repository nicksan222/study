import { serveIsolated } from '#core/isolation/bun';

import { createTimeline } from '../../../drawing/support/timeline.ts';
import { pagesOf } from '../../../scenes/support/pages.ts';
import { renderShort } from './render-short.ts';

serveIsolated(renderShort, async () => {
  const pages = pagesOf([{ scene: 'takeaway', say: 'Ready.', takeaway: 'Ready' }]);

  await renderShort(
    {
      timeline: createTimeline('storybook', pages),
      pictures: [],
      sound: { samples: new Float32Array(44_100), sampleRate: 44_100 }
    },
    () => undefined
  );
});
