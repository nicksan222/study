import type { AgentSkill } from '#core/ai';

export const choosingScenesSkill: AgentSkill = {
  name: 'Choosing scenes',
  description: 'How to pick the scene that has the shape of the idea.',
  guide: `Choose the scene whose shape is the shape of the idea.
- Order matters: steps, timeline or cycle. A cause leads to a result: cause_effect. Something is made of other things: parts, layers or tree.
- Two things share and differ: venn for overlap, side_by_side for the same points on each, table when there are three or more of them.
- Amounts: bars to rank, shares for parts of a whole, percentage for a single one, line_chart for change, formula and worked_example for calculation. Only with real numbers.
- New words: definition for one, vocabulary for several. A hard idea: analogy, with something from daily life.
- Pictures from the material are the best evidence there is. Look at what each shows, and build the scene around it: full_picture to introduce it, picture_detail to point at one spot, picture_notes to read it, two_pictures to compare.
- Do not use the same scene twice in a row unless the sequence calls for it, and do not put two scenes full of text next to each other. After a dense one, use a large simple one.
- A symbol is one or two plain English words for a thing that can be drawn, such as "sun" or "test tube". Leave it out when nothing concrete fits.
- key_points is the last resort. If the points have an order, a cause or a comparison in them, there is a better scene.`
};
