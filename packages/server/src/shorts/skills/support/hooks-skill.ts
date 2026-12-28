import type { AgentSkill } from '#core/ai';

export const hooksSkill: AgentSkill = {
  name: 'Opening a short',
  description: 'How to earn the first two seconds, before the viewer scrolls on.',
  guide: `The first scene is the hook. It is what the viewer sees while deciding whether to stay.
- Start from something the viewer already knows or believes, then open a gap: a question they cannot answer yet, a number that sounds wrong, a claim they would argue with, or a mistake most people make.
- Be concrete. "Why does a day on Venus last longer than its year?" works. "Let's learn about Venus" does not.
- Never open with a greeting, the name of the course, or an announcement of what the video is about.
- The hook makes a promise. The rest of the short keeps it, and the answer comes late enough to be worth waiting for.
- Never invent a surprise. A hook that the material does not support is a wrong fact in large letters.
Good: "You can boil water without heating it." "Half of these countries never signed it." "This cell has no nucleus. On purpose."
Weak: "Did you know that biology is fascinating?" "In this video we will see osmosis."`
};
