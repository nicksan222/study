/** Know-how for one craft that agents share. An agent lists the ones it needs in `skills`. */
export interface AgentSkill {
  readonly name: string;
  /** When the skill helps, for readers who choose among several. */
  readonly description: string;
  readonly guide: string;
}

const heading = 'Skills to apply in this task:';

export function withSkills(instructions: string, skills: readonly AgentSkill[]): string {
  if (skills.length === 0) return instructions;

  const guides = skills.map(({ name, guide }) => `## ${name}\n${guide}`);

  return `${instructions}\n\n${heading}\n${guides.join('\n\n')}`;
}
