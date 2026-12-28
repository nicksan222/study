import { z } from 'zod';

import { shortStyles } from '../drawing/style.ts';
import type { ShortsGuide } from '../entities/shorts-guide.entity.ts';
import { scenePresets } from '../scenes/scenes.ts';
import { sequences } from '../scenes/sequences.ts';
import { shortsSkills } from '../skills/index.ts';

/** Read from the presets themselves, so a new scene is in the guide as soon as it exists. */
export function shortsGuide(): ShortsGuide {
  return {
    styles: [...shortStyles],
    sequences: Object.entries(sequences).map(([name, { use, steps }]) => ({
      name,
      use,
      steps: steps.map(({ purpose, scenes }) => ({ purpose, scenes: [...scenes] }))
    })),
    scenes: Object.entries(scenePresets).map(([scene, { use, fields }]) => {
      const { properties = {}, required = [] } = z.toJSONSchema(z.object(fields as z.ZodRawShape), {
        io: 'input'
      });

      return { scene, use, fields: properties, required };
    }),
    skills: [...shortsSkills]
  };
}
