import { z } from 'zod';

import { shortStyles } from '../entities/short-style.entity.ts';
import type { ShortsGuide } from '../entities/shorts-guide.entity.ts';
import { scenePresets, useOf } from '../scenes/support/scenes.ts';
import { sequences } from '../scenes/support/sequences.ts';
import { shortsSkills } from '../skills/support/shorts-skills.ts';

/** Read from the presets themselves, so a new scene is in the guide as soon as it exists. */
export function shortsGuide(): ShortsGuide {
  return {
    styles: [...shortStyles],
    sequences: Object.entries(sequences).map(([name, { use, steps }]) => ({
      name,
      use,
      steps: steps.map(({ purpose, scenes }) => ({ purpose, scenes: [...scenes] }))
    })),
    scenes: Object.entries(scenePresets).map(([scene, preset]) => {
      const { properties = {}, required = [] } = z.toJSONSchema(
        z.object(preset.fields as z.ZodRawShape),
        {
          io: 'input'
        }
      );

      return { scene, use: useOf(preset), fields: properties, required };
    }),
    skills: [...shortsSkills]
  };
}
