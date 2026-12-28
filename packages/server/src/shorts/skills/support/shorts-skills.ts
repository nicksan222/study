import type { AgentSkill } from '#core/ai';

import { charactersSkill } from './characters-skill.ts';
import { choosingScenesSkill } from './choosing-scenes-skill.ts';
import { hooksSkill } from './hooks-skill.ts';
import { scriptsSkill } from './scripts-skill.ts';

/** What makes a study short good. Study's writer applies them, and `guide` hands them to code. */
export const shortsSkills: readonly AgentSkill[] = [
  hooksSkill,
  scriptsSkill,
  charactersSkill,
  choosingScenesSkill
];
